import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { parseSessionId } from '@/lib/session';
import { enrichReplaceSearchHits } from '@/lib/search-replace-enrich';
import type { SearchHitBase } from '@/lib/search-replace-labels';
import { catalogCodeKey, filterPickableByListStatus } from '@/lib/catalog-active';

export const dynamic = 'force-dynamic';

// Tìm sản phẩm khi gõ (mã hàng / mã vạch / tên không cần dấu) - xử lý trong database.
// Khi có store (+ sessionId tùy chọn): gắn tồn đợt / đã kiểm / giá bán và xếp ưu tiên chưa kiểm / kiểm thiếu.
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const q = (params.get('q') || '').trim();
    if (q.length < 2) return NextResponse.json({ success: true, data: [] });

    const store = (params.get('store') || '').trim();
    const sessionId = parseSessionId(params.get('sessionId'));
    const enrich = store.length > 0 || params.get('enrich') === '1';

    // Lấy dư rồi lọc mã Ngừng theo dõi, để danh sách gõ vẫn đủ mã đang theo dõi.
    const { data, error } = await db().rpc('search_products', { p_query: q.slice(0, 80), p_limit: 50 });
    if (error) throw error;

    const raw = (data || []) as {
      ma_hang: string;
      ma_vach: string;
      ten: string;
      dvt: string;
      catalog_kind?: string;
    }[];
    // search_products đã lọc tracked. Ẩn mã Ngừng theo dõi bằng bản trạng thái đi kèm app, không hỏi lại DB.
    const allowed = filterPickableByListStatus(raw.map((p) => p.ma_hang));
    const base: SearchHitBase[] = raw
      .filter((p) => allowed.has(catalogCodeKey(p.ma_hang)))
      .slice(0, 20)
      .map((p) => ({
        maHang: p.ma_hang,
        maVach: p.ma_vach,
        ten: p.ten,
        dvt: p.dvt,
        catalogKind: p.catalog_kind === 'out' ? 'out' : 'in',
      }));

    if (!enrich || !store) {
      return NextResponse.json({ success: true, data: base });
    }

    const enriched = await enrichReplaceSearchHits(base, { store, sessionId });
    return NextResponse.json({ success: true, data: enriched, enriched: true });
  } catch (error) {
    return fail(error);
  }
}
