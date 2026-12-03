import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

// Tìm sản phẩm khi gõ (mã hàng / mã vạch / tên không cần dấu) - xử lý trong database.
export async function GET(request: Request) {
  try {
    const q = (new URL(request.url).searchParams.get('q') || '').trim();
    if (q.length < 2) return NextResponse.json({ success: true, data: [] });

    const { data, error } = await db().rpc('search_products', { p_query: q.slice(0, 80), p_limit: 20 });
    if (error) throw error;

    return NextResponse.json({
      success: true,
      data: (data || []).map((p: { ma_hang: string; ma_vach: string; ten: string; dvt: string; catalog_kind?: string }) => ({
        maHang: p.ma_hang,
        maVach: p.ma_vach,
        ten: p.ten,
        dvt: p.dvt,
        catalogKind: p.catalog_kind === 'out' ? 'out' : 'in',
      })),
    });
  } catch (error) {
    return fail(error);
  }
}
