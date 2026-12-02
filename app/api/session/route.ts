import { NextResponse } from 'next/server';
import { db, fail, getStoreId } from '@/lib/supabase';
import { checkAdminAccess } from '@/lib/admin-auth';
import { resolveSession, sessionPayload } from '@/lib/session';
import { loadStockSnapshot } from '@/lib/stock-snapshot';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type SessionSummary = {
  id: number;
  name: string;
  status: 'open' | 'closed';
  stock_taken_at: string | null;
  opened_at: string;
  opened_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  is_legacy: boolean;
  stock_items: number | string;
  counted_items: number | string;
  counted_qty: number | string;
  count_rows: number | string;
};

const toPayload = (s: SessionSummary) => ({
  id: s.id,
  name: s.name,
  status: s.status,
  stockTakenAt: s.stock_taken_at,
  openedAt: s.opened_at,
  openedBy: s.opened_by,
  closedAt: s.closed_at,
  closedBy: s.closed_by,
  isLegacy: s.is_legacy,
  stockItems: Number(s.stock_items),
  countedItems: Number(s.counted_items),
  countedQty: Number(s.counted_qty),
  countRows: Number(s.count_rows),
});

// Danh sách các đợt kiểm kê của 1 kho: 1 đợt đang mở (nếu có) + các đợt đã chốt
export async function GET(request: Request) {
  try {
    const store = new URL(request.url).searchParams.get('store') || '';
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    const { data, error } = await db().rpc('sessions_for_store', { p_store: store });
    if (error) throw error;

    const all = ((data || []) as SessionSummary[]).map(toPayload);
    return NextResponse.json({
      success: true,
      current: all.find((s) => s.status === 'open') ?? null,
      past: all.filter((s) => s.status === 'closed'),
    });
  } catch (error) {
    return fail(error);
  }
}

// POST { action: 'open' | 'refresh' | 'close', store, pin, user, name? }  (cần PIN quản trị)
//  open    : mở đợt mới + chụp tồn kho của kho này NGAY BÂY GIỜ từ Google Sheets
//  refresh : chụp lại tồn kho (chỉ khi đợt chưa có số liệu kiểm nào)
//  close   : chốt số, khoá đợt vĩnh viễn
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { action, store, pin, user, name } = body as Record<string, string | undefined>;

    const auth = checkAdminAccess(request, pin);
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    if (!store || !(await getStoreId(store))) {
      return NextResponse.json({ success: false, error: 'Kho không hợp lệ' }, { status: 400 });
    }
    const by = String(user || '').trim() || 'admin';

    if (action === 'open') {
      const { data: id, error } = await db().rpc('open_session', {
        p_store: store,
        p_by: by,
        p_name: name || null,
        p_taken_at: new Date().toISOString(),
      });
      if (error) throw error;

      try {
        const snapshot = await loadStockSnapshot(store, Number(id));
        return NextResponse.json({ success: true, session: sessionPayload(await resolveSession(store, Number(id))), snapshot });
      } catch (loadError) {
        // Không chụp được tồn kho => bỏ đợt vừa tạo (còn trống, đang mở nên xóa được) để không kẹt kho
        await db().from('sessions').delete().eq('id', Number(id));
        throw loadError;
      }
    }

    if (action === 'refresh') {
      const session = await resolveSession(store);
      if (!session) {
        return NextResponse.json({ success: false, error: 'Kho chưa có đợt kiểm kê đang mở' }, { status: 409 });
      }
      const { count, error: countError } = await db()
        .from('counts')
        .select('id', { count: 'exact', head: true })
        .eq('session_id', session.id);
      if (countError) throw countError;
      if ((count ?? 0) > 0) {
        return NextResponse.json(
          {
            success: false,
            error: `Đợt này đã có ${count} dòng kiểm, không thể chụp lại tồn kho (sẽ làm lệch số đã nhập). Hãy chốt đợt này rồi mở đợt mới.`,
          },
          { status: 409 }
        );
      }

      const snapshot = await loadStockSnapshot(store, session.id);
      const { error: updateError } = await db()
        .from('sessions')
        .update({ stock_taken_at: new Date().toISOString() })
        .eq('id', session.id);
      if (updateError) throw updateError;
      return NextResponse.json({ success: true, session: sessionPayload(await resolveSession(store, session.id)), snapshot });
    }

    if (action === 'close') {
      const { data: id, error } = await db().rpc('close_session', { p_store: store, p_by: by });
      if (error) throw error;
      return NextResponse.json({ success: true, session: sessionPayload(await resolveSession(store, Number(id))) });
    }

    return NextResponse.json({ success: false, error: 'Hành động không hợp lệ' }, { status: 400 });
  } catch (error) {
    return fail(error);
  }
}
