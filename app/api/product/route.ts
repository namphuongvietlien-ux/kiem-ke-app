import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { catalogCodeKey, catalogEntryBlock, filterPickableMaHang, stoppedCatalogMessage } from '@/lib/catalog-active';

export const dynamic = 'force-dynamic';

type ScanCandidate = {
  maHang: string;
  barcode: string;
  name: string;
  unit: string;
  catalogKind?: string;
  inStock?: boolean;
};

type ScanLookup = {
  ok: boolean;
  found?: boolean;
  stopped?: boolean;
  message?: string;
  code?: string;
  error?: string;
  sessionId?: number;
  ambiguous?: boolean;
  candidates?: ScanCandidate[];
  product?: {
    maHang: string;
    barcode: string;
    name: string;
    unit: string;
    sysQty: number | string;
    catalogKind?: string;
    scannedUnit: { dvt: string; ratio: number | string | null } | null;
    altUnits?: { dvt: string; ratio: number | string | null; barcode?: string }[];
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
      return NextResponse.json({
        success: true,
        found: false,
        stopped: Boolean(result.stopped),
        message: result.message || null,
        sessionId: result.sessionId ?? null,
      });
    }

    const blocked = await catalogEntryBlock([result.product.maHang]);
    if (blocked) {
      return NextResponse.json({
        success: true,
        found: false,
        stopped: true,
        message: blocked.message || stoppedCatalogMessage(result.product.maHang, result.product.name),
        sessionId: result.sessionId ?? null,
      });
    }

    const su = result.product.scannedUnit;
    const rawCandidates = Array.isArray(result.candidates) ? result.candidates : [];
    const allowedCandidates = await filterPickableMaHang(rawCandidates.map((c) => c.maHang));
    const candidates = rawCandidates.filter((c) => allowedCandidates.has(catalogCodeKey(c.maHang)));
    if (rawCandidates.length > 0 && candidates.length === 0) {
      return NextResponse.json({
        success: true,
        found: false,
        stopped: true,
        message: stoppedCatalogMessage(result.product.maHang, result.product.name),
        sessionId: result.sessionId ?? null,
      });
    }
    const altUnits = (Array.isArray(result.product.altUnits) ? result.product.altUnits : [])
      .map((u) => ({
        dvt: String(u.dvt || '').trim(),
        ratio: u.ratio === null || u.ratio === undefined ? null : Number(u.ratio),
        barcode: String(u.barcode || ''),
      }))
      .filter((u) => u.dvt && u.ratio != null && Number.isFinite(u.ratio) && u.ratio > 0);
    return NextResponse.json({
      success: true,
      found: true,
      sessionId: result.sessionId ?? null,
      ambiguous: Boolean(result.ambiguous) && candidates.length > 1,
      candidates: candidates.map((c) => ({
        maHang: c.maHang,
        barcode: c.barcode || '',
        name: c.name || '',
        unit: c.unit || '-',
        catalogKind: c.catalogKind === 'out' ? 'out' : 'in',
        inStock: Boolean(c.inStock),
      })),
      product: {
        maHang: result.product.maHang,
        barcode: result.product.barcode,
        name: result.product.name,
        unit: result.product.unit || '-',
        sysQty: Number(result.product.sysQty ?? 0),
        catalogKind: result.product.catalogKind === 'out' ? 'out' : 'in',
        scannedUnit: su
          ? { dvt: su.dvt, ratio: su.ratio === null || su.ratio === undefined ? null : Number(su.ratio) }
          : null,
        altUnits,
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
