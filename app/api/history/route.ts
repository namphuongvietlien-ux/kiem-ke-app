import { NextResponse } from 'next/server';
import { db, escapeLike, fail, isAdminName } from '@/lib/supabase';
import { isFullAdminName } from '@/lib/adjust-auth';
import { parseQty } from '@/lib/qty';
import { parseSessionId, resolveSession } from '@/lib/session';
import { actorRoleFromName, writeAudit } from '@/lib/audit';
import { catalogCodeKey, catalogEntryBlock } from '@/lib/catalog-active';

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
  is_outside: boolean | null;
  stores: { name: string } | { name: string }[] | null;
  sessions: { name: string; status: string } | { name: string; status: string }[] | null;
};

const first = <T,>(v: T | T[] | null): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });

const PAGE = 1000;

// 1. LỊCH SỬ theo đợt của kho — lấy HẾT dòng (phân trang server), không cắt theo thời gian.
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    const currentUser = (params.get('currentUser') || '').trim();
    const searchUser = (params.get('searchUser') || '').trim();
    const isAdmin = isAdminName(currentUser);

    const session = store ? await resolveSession(store, parseSessionId(params.get('sessionId'))) : null;
    if (store && !session) {
      return NextResponse.json({ success: true, data: [], total: 0, truncated: false });
    }

    const rows: HistoryRow[] = [];
    for (let from = 0; ; from += PAGE) {
      let query = db()
        .from('counts')
        .select(
          'id,counted_at,location,ma_hang,ten,sys_qty,count_qty,diff,ma_vach,user_name,is_outside,stores(name),sessions(name,status)'
        )
        .order('counted_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE - 1);

      if (session) query = query.eq('session_id', session.id);

      if (isAdmin) {
        if (searchUser) query = query.ilike('user_name', `%${escapeLike(searchUser)}%`);
      } else {
        if (!currentUser) return NextResponse.json({ success: true, data: [], total: 0, truncated: false });
        query = query.ilike('user_name', escapeLike(currentUser));
      }

      const { data, error } = await query;
      if (error) throw error;
      const page = (data || []) as unknown as HistoryRow[];
      rows.push(...page);
      if (page.length < PAGE) break;
    }

    const history = rows.map((row) => {
      const storeName = first(row.stores)?.name;
      const sess = first(row.sessions);
      return {
        id: row.id,
        time: formatTime(row.counted_at),
        store: storeName || '',
        sessionName: sess?.name || '',
        sessionStatus: sess?.status || '',
        location: row.location || '',
        maHang: row.ma_hang || '',
        tenHang: row.ten || '',
        slHeThong: Number(row.sys_qty),
        slThucTe: Number(row.count_qty),
        chenhLech: Number(row.diff),
        maVach: row.ma_vach || '',
        dvt: '',
        userName: row.user_name || '',
        ngoaiDanhMuc: Boolean(row.is_outside),
      };
    });

    return NextResponse.json({
      success: true,
      data: history,
      total: history.length,
      truncated: false,
      sessionId: session?.id ?? null,
    });
  } catch (error) {
    return fail(error);
  }
}

// 2. SỬA: số lượng / mã hàng / vị trí (chỉ Admin, đợt đang mở; khu khóa vẫn bị chặn ở DB)
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const id = Number(body.id);
    if (!Number.isInteger(id) || id < 1) {
      return NextResponse.json({ success: false, error: 'Dòng không hợp lệ' }, { status: 400 });
    }
    if (!isFullAdminName(String(body.currentUser || ''))) {
      return NextResponse.json({ success: false, error: 'Chỉ Phuong được sửa. Tên admin chỉ được xem.' }, { status: 403 });
    }

    const { data: existing, error: findErr } = await db()
      .from('counts')
      .select('id,session_id,ma_hang,ten,ma_vach,dvt,sys_qty,count_qty,location')
      .eq('id', id)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy dòng cần sửa (có thể đã bị xóa)' }, { status: 404 });
    }

    const patch: Record<string, unknown> = {};

    if (body.newQty !== undefined && body.newQty !== null && body.newQty !== '') {
      const newQty = parseQty(body.newQty);
      if (!Number.isFinite(newQty)) {
        return NextResponse.json({ success: false, error: 'Số lượng không hợp lệ' }, { status: 400 });
      }
      patch.count_qty = newQty;
    }

    if (typeof body.location === 'string') {
      patch.location = body.location.trim();
    }

    if (typeof body.maHang === 'string' && body.maHang.trim()) {
      const maHang = body.maHang.trim();
      if (catalogCodeKey(maHang) !== catalogCodeKey(existing.ma_hang || '')) {
        const blocked = await catalogEntryBlock([maHang]);
        if (blocked) {
          return NextResponse.json({ success: false, error: blocked.message, stopped: true }, { status: 409 });
        }
      }
      patch.ma_hang = maHang;

      // Tên / ĐVT / mã vạch: ưu tiên body, rồi products, rồi giữ cũ
      const { data: prod } = await db()
        .from('products')
        .select('ten,dvt,ma_vach')
        .eq('ma_hang', maHang)
        .maybeSingle();

      const { data: stock } = await db()
        .from('stock')
        .select('qty,ten,dvt,ma_vach')
        .eq('session_id', existing.session_id)
        .eq('ma_hang', maHang)
        .maybeSingle();

      patch.ten =
        (typeof body.ten === 'string' && body.ten.trim()) ||
        stock?.ten ||
        prod?.ten ||
        existing.ten ||
        '';
      patch.dvt =
        (typeof body.dvt === 'string' && body.dvt.trim()) ||
        stock?.dvt ||
        prod?.dvt ||
        existing.dvt ||
        '-';
      patch.ma_vach =
        (typeof body.maVach === 'string' && body.maVach.trim()) ||
        stock?.ma_vach ||
        prod?.ma_vach ||
        '';
      // Đổi mã → lấy lại tồn hệ thống theo mã mới trong đợt
      patch.sys_qty = stock?.qty != null ? Number(stock.qty) : 0;
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ success: false, error: 'Không có trường nào để cập nhật' }, { status: 400 });
    }

    const beforeSnap = {
      maHang: existing.ma_hang,
      ten: existing.ten,
      maVach: existing.ma_vach,
      dvt: existing.dvt,
      sysQty: existing.sys_qty,
      countQty: existing.count_qty,
      location: existing.location,
    };

    const { data, error } = await db().from('counts').update(patch).eq('id', id).select('id,ma_hang,ten,ma_vach,dvt,sys_qty,count_qty,location');
    if (error) throw error;
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: 'Không cập nhật được (đợt đã chốt hoặc khu đã khóa?)' }, { status: 404 });
    }
    const after = data[0];
    await writeAudit({
      sessionId: existing.session_id,
      entityType: 'count',
      entityId: id,
      action: 'update',
      actor: String(body.currentUser || ''),
      actorRole: actorRoleFromName(String(body.currentUser || '')),
      before: beforeSnap,
      after: {
        maHang: after.ma_hang,
        ten: after.ten,
        maVach: after.ma_vach,
        dvt: after.dvt,
        sysQty: after.sys_qty,
        countQty: after.count_qty,
        location: after.location,
      },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error);
  }
}

// 3. XÓA DÒNG
export async function DELETE(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const id = parseInt(params.get('id') || '', 10);
    if (!Number.isInteger(id) || id < 1) {
      return NextResponse.json({ success: false, error: 'Dòng không hợp lệ' }, { status: 400 });
    }
    if (!isFullAdminName(String(params.get('currentUser') || ''))) {
      return NextResponse.json({ success: false, error: 'Chỉ Phuong được xóa. Tên admin chỉ được xem.' }, { status: 403 });
    }

    const { data: existing } = await db()
      .from('counts')
      .select('id,session_id,ma_hang,ten,count_qty,location,user_name')
      .eq('id', id)
      .maybeSingle();

    const { data, error } = await db().from('counts').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy dòng cần xóa (có thể đã bị xóa)' }, { status: 404 });
    }
    if (existing?.session_id) {
      await writeAudit({
        sessionId: existing.session_id,
        entityType: 'count',
        entityId: id,
        action: 'delete',
        actor: String(params.get('currentUser') || ''),
        actorRole: actorRoleFromName(String(params.get('currentUser') || '')),
        before: existing,
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error);
  }
}
