import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type ScanLookup = {
  ok: boolean;
  found?: boolean;
  code?: string;
  error?: string;
  sessionId?: number;
  product?: {
    maHang: string;
    barcode: string;
    name: string;
    unit: string;
    sysQty: number | string;
    scannedUnit: { dvt: string; ratio: number | string | null } | null;
  };
  counted?: {
    total: number | string;
    by: string;
    rows: number | string;
  };
};

// Tra cứu sau quét / chọn SP: 1 RPC (kho + đợt + SP + tồn + đã kiểm) — xem kiemke.scan_lookup
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store') || '';
    const maHang = (params.get('maHang') || '').trim();
    const code = (params.get('code') || '').trim();
    if (!maHang && !code) {
      return NextResponse.json({ success: false, error: 'Thiếu mã sản phẩm' }, { status: 400 });
    }

    const { data, error } = await db().rpc('scan_lookup', {
      p_store: store,
      p_code: code || null,
      p_ma_hang: maHang || null,
    });
    if (error) throw error;

    const result = (data || {}) as ScanLookup;
    if (!result.ok) {
      const status = result.code === 'NO_SESSION' ? 409 : 400;
      return NextResponse.json(
        { success: false, code: result.code, error: result.error || 'Không tra cứu được' },
        { status }
      );
    }

    if (!result.found || !result.product) {
      return NextResponse.json({ success: true, found: false, sessionId: result.sessionId ?? null });
    }

    const su = result.product.scannedUnit;
    return NextResponse.json({
      success: true,
      found: true,
      sessionId: result.sessionId ?? null,
      product: {
        maHang: result.product.maHang,
        barcode: result.product.barcode,
        name: result.product.name,
        unit: result.product.unit || '-',
        sysQty: Number(result.product.sysQty ?? 0),
        scannedUnit: su
          ? { dvt: su.dvt, ratio: su.ratio === null || su.ratio === undefined ? null : Number(su.ratio) }
          : null,
      },
      counted: {
        totalCounted: Number(result.counted?.total ?? 0),
        countedBy: result.counted?.by ?? '',
        countRows: Number(result.counted?.rows ?? 0),
      },
    });
  } catch (error) {
    return fail(error);
  }
}
