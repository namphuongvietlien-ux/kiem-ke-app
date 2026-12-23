import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import {
  catalogCodeKey,
  catalogEntryBlock,
  catalogListBlock,
  filterPickableByListStatus,
  stoppedCatalogMessage,
} from '@/lib/catalog-active';
import { lookupRememberedOutside } from '@/lib/outside-remember-db';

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
      if (result.stopped) {
        return NextResponse.json({
          success: true,
          found: false,
          stopped: true,
          message: result.message || null,
          sessionId: result.sessionId ?? null,
        });
      }

      const lookupCode = code || maHang;
      const blockedUnknown =
        catalogListBlock(lookupCode) || (lookupCode ? await catalogEntryBlock([lookupCode]) : null);
      if (blockedUnknown) {
        return NextResponse.json({
          success: true,
          found: false,
          stopped: true,
          message: blockedUnknown.message,
          sessionId: result.sessionId ?? null,
        });
      }

      // Mã ngoài danh mục đã nhập 1 lần trong đợt này: lần sau lấy lại tên/size/giá.
      const remembered = lookupCode ? await lookupRememberedOutside(store, lookupCode) : null;
      if (remembered) {
        return NextResponse.json({
          success: true,
          found: true,
          rememberedOutside: true,
          sessionId: remembered.sessionId ?? result.sessionId ?? null,
          product: {
            maHang: remembered.product.maHang,
            barcode: remembered.product.barcode,
            name: remembered.product.name,
            unit: remembered.product.unit,
            sysQty: 0,
            catalogKind: 'out',
            size: remembered.product.size,
            price: remembered.product.price,
            isOutside: true,
            remembered: true,
            outsideConfirmed: true,
            scannedUnit: null,
            altUnits: [],
          },
          counted: remembered.counted,
        });
      }

      return NextResponse.json({
        success: true,
        found: false,
        stopped: false,
        message: result.message || null,
        sessionId: result.sessionId ?? null,
      });
    }

    // scan_lookup đã chỉ trả mã tracked. Cổng còn lại là cột Trạng thái trên file, đọc trong bộ nhớ.
    const blocked = catalogListBlock(result.product.maHang, result.product.name);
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
    const allowedCandidates = filterPickableByListStatus(rawCandidates.map((c) => c.maHang));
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
