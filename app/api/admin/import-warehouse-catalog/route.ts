import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { applyCatalog } from '@/lib/stock-import';
import { fail } from '@/lib/supabase';
import { outsideSlugCode } from '@/lib/warehouse-sheet';
import type { CatalogRow } from '@/lib/import-excel';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

function authorized(request: Request): boolean {
  const expected = process.env.ADMIN_SYNC_TOKEN || '';
  const got = request.headers.get('x-admin-token') || '';
  if (!expected || expected.length < 16) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

type IncomingRow = {
  ma_hang: string;
  ma_vach?: string;
  ten: string;
  dvt?: string;
  catalog_kind?: 'in' | 'out';
};

/**
 * POST /api/admin/import-warehouse-catalog
 * Header: x-admin-token = ADMIN_SYNC_TOKEN
 * Body JSON: { products: [{ ma_hang, ma_vach?, ten, dvt?, catalog_kind? }] }
 *
 * Dùng để nạp lại danh mục từ sheet DanhSach (+ vài mã NDM ngoài danh mục).
 * Không ghi tồn kho / không đụng đợt đang mở.
 */
export async function POST(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ success: false, error: 'Không có quyền' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const raw = Array.isArray(body?.products) ? (body.products as IncomingRow[]) : [];
    if (!raw.length) {
      return NextResponse.json({ success: false, error: 'Thiếu products[]' }, { status: 400 });
    }

    const products: CatalogRow[] = raw
      .map((r) => {
        const ten = String(r.ten || '').trim();
        let ma = String(r.ma_hang || '').trim();
        const kind = r.catalog_kind === 'out' ? 'out' : 'in';
        if (!ma && ten && kind === 'out') ma = outsideSlugCode(ten);
        if (!ma || !ten) return null;
        return {
          ma_hang: ma,
          ma_vach: String(r.ma_vach || (/^\d{8,}$/.test(ma) ? ma : '')).trim(),
          ten,
          dvt: String(r.dvt || '-').trim() || '-',
          catalog_kind: kind,
        } satisfies CatalogRow;
      })
      .filter((x): x is CatalogRow => !!x);

    const result = await applyCatalog(products, []);
    return NextResponse.json({
      success: true,
      imported: result,
      total: products.length,
      outside: products.filter((p) => p.catalog_kind === 'out').length,
    });
  } catch (error) {
    return fail(error);
  }
}
