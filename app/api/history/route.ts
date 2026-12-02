import { NextResponse } from 'next/server';
import { db, escapeLike, fail, isAdminName } from '@/lib/supabase';
import { parseQty } from '@/lib/qty';
import { parseSessionId, resolveSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

type HistoryRow = {
  id: number;
  counted_at: string;
  location: string;
  ma_hang: string;
  ten: string;
  sys_qty: number | string;
  count_qty: number | string;
  diff: number | string;
  ma_vach: string;
  user_name: string;
  stores: { name: string } | { name: string }[] | null;
  sessions: { name: string; status: string } | { name: string; status: string }[] | null;
};

const first = <T,>(v: T | T[] | null): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

// 1. LỊCH SỬ (có phân quyền), tính theo ĐỢT KIỂM KÊ: mặc định đợt đang mở của kho, hoặc ?sessionId= để xem lại đợt đã chốt.
//    Admin có thể tìm theo người trên mọi kho/mọi đợt; nhân viên chỉ xem dòng của mình.
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    const currentUser = (params.get('currentUser') || '').trim();
    const searchUser = (params.get('searchUser') || '').trim();
    const isAdmin = isAdminName(currentUser);

    let query = db()
      .from('counts')
      .select('id,counted_at,location,ma_hang,ten,sys_qty,count_qty,diff,ma_vach,user_name,stores(name),sessions(name,status)')
      .order('counted_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1000);

    const scopeToSession = async () => {
      const session = store ? await resolveSession(store, parseSessionId(params.get('sessionId'))) : null;
      return session;
    };

    if (isAdmin) {
      if (searchUser) {
        query = query.ilike('user_name', `%${escapeLike(searchUser)}%`);
      } else if (store) {
        const session = await scopeToSession();
        if (!session) return NextResponse.json({ success: true, data: [] });
        query = query.eq('session_id', session.id);
      }
    } else {
      if (!currentUser) return NextResponse.json({ success: true, data: [] });
      if (store) {
        const session = await scopeToSession();
        if (!session) return NextResponse.json({ success: true, data: [] });
        query = query.eq('session_id', session.id);
      }
      query = query.ilike('user_name', escapeLike(currentUser));
    }

    const { data, error } = await query;
    if (error) throw error;

    const history = ((data || []) as unknown as HistoryRow[]).map((row) => {
      const storeName = first(row.stores)?.name;
      const session = first(row.sessions);
      return {
        id: row.id,
        time: formatTime(row.counted_at),
        store: storeName || '',
        sessionName: session?.name || '',
        sessionStatus: session?.status || '',
        location: row.location || '',
        maHang: row.ma_hang || '',
        tenHang: row.ten || '',
        slHeThong: Number(row.sys_qty),
        slThucTe: Number(row.count_qty),
        chenhLech: Number(row.diff),
        maVach: row.ma_vach || '',
        userName: row.user_name || '',
      };
    });

    return NextResponse.json({ success: true, data: history });
  } catch (error) {
    return fail(error);
  }
}

// 2. SỬA SỐ LƯỢNG (chênh lệch tự tính lại trong database)
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const id = Number(body.id);
    if (!Number.isInteger(id) || id < 1) {
      return NextResponse.json({ success: false, error: 'Dòng không hợp lệ' }, { status: 400 });
    }
    if (!isAdminName(body.currentUser)) {
      return NextResponse.json({ success: false, error: 'Chỉ Admin được sửa' }, { status: 403 });
    }
    const newQty = parseQty(body.newQty);
    if (!Number.isFinite(newQty)) {
      return NextResponse.json({ success: false, error: 'Số lượng không hợp lệ' }, { status: 400 });
    }

    const { data, error } = await db().from('counts').update({ count_qty: newQty }).eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy dòng cần sửa (có thể đã bị xóa)' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error);
  }
}

// 3. XÓA DÒNG (theo id cố định, không bị lệch khi có dòng khác bị xóa)
export async function DELETE(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const id = parseInt(params.get('id') || '', 10);
    if (!Number.isInteger(id) || id < 1) {
      return NextResponse.json({ success: false, error: 'Dòng không hợp lệ' }, { status: 400 });
    }
    if (!isAdminName(params.get('currentUser'))) {
      return NextResponse.json({ success: false, error: 'Chỉ Admin được xóa' }, { status: 403 });
    }

    const { data, error } = await db().from('counts').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy dòng cần xóa (có thể đã bị xóa)' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error);
  }
}
