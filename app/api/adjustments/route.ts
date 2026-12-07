import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess, checkAdminAccess } from '@/lib/admin-auth';
import { isAdminActor, isKetoanName, isViewerName } from '@/lib/adjust-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';
import { actorRoleFromName, writeAudit } from '@/lib/audit';
import { parseQty } from '@/lib/qty';

export const dynamic = 'force-dynamic';

type AdjustRow = {
  id: number;
  session_id: number;
  ma_hang: string;
  ten: string;
  dvt: string;
  ma_vach: string;
  qty_de_xuat: number | string;
  qty_he_thong: number | string;
  ma_hang_lien_quan: string | null;
  loai: string;
  status: string;
  note: string | null;
  source: string;
  created_by: string | null;
  created_at: string;
  updated_by: string | null;
  updated_at: string;
  confirmed_by: string | null;
  confirmed_at: string | null;
};

const mapRow = (r: AdjustRow) => ({
  id: r.id,
  sessionId: r.session_id,
  maHang: r.ma_hang,
  ten: r.ten,
  dvt: r.dvt,
  maVach: r.ma_vach,
  qtyDeXuat: Number(r.qty_de_xuat),
  qtyHeThong: Number(r.qty_he_thong),
  maHangLienQuan: r.ma_hang_lien_quan || '',
  loai: r.loai,
  status: r.status,
  note: r.note || '',
  source: r.source,
  createdBy: r.created_by || '',
  createdAt: r.created_at,
  updatedBy: r.updated_by || '',
  updatedAt: r.updated_at,
  confirmedBy: r.confirmed_by || '',
  confirmedAt: r.confirmed_at,
});

const SELECT =
  'id,session_id,ma_hang,ten,dvt,ma_vach,qty_de_xuat,qty_he_thong,ma_hang_lien_quan,loai,status,note,source,created_by,created_at,updated_by,updated_at,confirmed_by,confirmed_at';

// GET ?store=&sessionId=&pin=&status=
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu kho' }, { status: 400 });
    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });

    let q = db().from('adjust_lines').select(SELECT).eq('session_id', session.id).order('updated_at', { ascending: false });
    const status = (params.get('status') || '').trim();
    if (status) q = q.eq('status', status);

    const { data, error } = await q;
    if (error) throw error;

    const rows = ((data || []) as AdjustRow[]).map(mapRow);
    const byStatus: Record<string, number> = {};
    for (const r of rows) byStatus[r.status] = (byStatus[r.status] || 0) + 1;

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      data: rows,
      byStatus,
    });
  } catch (error) {
    return fail(error);
  }
}

// POST — tạo 1 dòng hoặc hàng loạt từ can-tru
// body: { store, pin, currentUser, sessionId?, line? | lines? }
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const store = String(body.store || '').trim();
    const actor = String(body.currentUser || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu kho' }, { status: 400 });
    if (isViewerName(actor)) {
      return NextResponse.json({ success: false, error: 'Tên admin chỉ được xem, không tạo điều chỉnh' }, { status: 403 });
    }
    const auth = checkAdminAccess(request, body.pin);
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!isAdminActor(actor) && !isKetoanName(actor)) {
      return NextResponse.json({ success: false, error: 'Không có quyền tạo dòng điều chỉnh' }, { status: 403 });
    }

    const session = await resolveSession(store, parseSessionId(body.sessionId));
    if (!session) return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });

    const rawLines: unknown[] = Array.isArray(body.lines) ? body.lines : body.line ? [body.line] : [];
    if (!rawLines.length) {
      return NextResponse.json({ success: false, error: 'Thiếu dòng điều chỉnh' }, { status: 400 });
    }

    const inserts = [];
    for (const raw of rawLines) {
      const L = raw as Record<string, unknown>;
      const maHang = String(L.maHang || '').trim();
      const qty = parseQty(L.qtyDeXuat);
      if (!maHang || !Number.isFinite(qty)) continue;
      inserts.push({
        session_id: session.id,
        ma_hang: maHang,
        ten: String(L.ten || '').trim(),
        dvt: String(L.dvt || '-').trim() || '-',
        ma_vach: String(L.maVach || '').trim(),
        qty_de_xuat: qty,
        qty_he_thong: Number.isFinite(Number(L.qtyHeThong)) ? Number(L.qtyHeThong) : 0,
        ma_hang_lien_quan: String(L.maHangLienQuan || '').trim() || null,
        loai: String(L.loai || 'dieu_chinh'),
        status: String(L.status || 'draft'),
        note: String(L.note || '').trim() || null,
        source: String(L.source || 'manual'),
        created_by: actor,
        updated_by: actor,
        updated_at: new Date().toISOString(),
      });
    }
    if (!inserts.length) {
      return NextResponse.json({ success: false, error: 'Không có dòng hợp lệ' }, { status: 400 });
    }

    const { data, error } = await db().from('adjust_lines').insert(inserts).select(SELECT);
    if (error) throw error;
    const rows = ((data || []) as AdjustRow[]).map(mapRow);
    for (const r of rows) {
      await writeAudit({
        sessionId: session.id,
        entityType: 'adjust_line',
        entityId: r.id,
        action: 'create',
        actor,
        actorRole: actorRoleFromName(actor),
        after: r,
        note: `Tạo từ ${r.source}`,
      });
    }

    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    return fail(error);
  }
}

// PUT — sửa qty/note hoặc đổi status (submit/confirm/reject/upload)
// body: { store, pin, currentUser, sessionId?, id, ...fields } | { ids[], action }
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const store = String(body.store || '').trim();
    const actor = String(body.currentUser || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu kho' }, { status: 400 });
    if (isViewerName(actor)) {
      return NextResponse.json({ success: false, error: 'Tên admin chỉ được xem, không sửa điều chỉnh' }, { status: 403 });
    }
    if (!isKetoanName(actor)) {
      const auth = checkAdminAccess(request, body.pin);
      if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const session = await resolveSession(store, parseSessionId(body.sessionId));
    if (!session) return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });

    const action = String(body.action || '').trim(); // submit | confirm | reject | upload | ''
    const ids: number[] = Array.isArray(body.ids)
      ? body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : body.id
        ? [Number(body.id)]
        : [];

    if (!ids.length) return NextResponse.json({ success: false, error: 'Thiếu id' }, { status: 400 });

    const { data: existing, error: findErr } = await db()
      .from('adjust_lines')
      .select(SELECT)
      .eq('session_id', session.id)
      .in('id', ids);
    if (findErr) throw findErr;
    const list = (existing || []) as AdjustRow[];
    if (!list.length) return NextResponse.json({ success: false, error: 'Không tìm thấy dòng' }, { status: 404 });

    if (action) {
      const statusMap: Record<string, string> = {
        submit: 'cho_xac_nhan',
        confirm: 'da_xac_nhan',
        reject: 'tu_choi',
        upload: 'da_upload',
      };
      const nextStatus = statusMap[action];
      if (!nextStatus) {
        return NextResponse.json({ success: false, error: 'Action không hợp lệ' }, { status: 400 });
      }
      if ((action === 'confirm' || action === 'reject') && !isKetoanName(actor) && !isAdminActor(actor)) {
        return NextResponse.json({ success: false, error: 'Chỉ kế toán/Phuong được xác nhận hoặc từ chối' }, { status: 403 });
      }
      if (action === 'submit' && !isAdminActor(actor)) {
        return NextResponse.json({ success: false, error: 'Chỉ Phuong gửi sang kế toán' }, { status: 403 });
      }
      if (action === 'upload' && !isAdminActor(actor) && !isKetoanName(actor)) {
        return NextResponse.json({ success: false, error: 'Chỉ kế toán/Phuong đánh dấu đã upload' }, { status: 403 });
      }

      const patch: Record<string, unknown> = {
        status: nextStatus,
        updated_by: actor,
        updated_at: new Date().toISOString(),
      };
      if (action === 'confirm' || action === 'reject') {
        patch.confirmed_by = actor;
        patch.confirmed_at = new Date().toISOString();
      }
      if (typeof body.note === 'string' && body.note.trim()) patch.note = body.note.trim();

      const { data, error } = await db()
        .from('adjust_lines')
        .update(patch)
        .eq('session_id', session.id)
        .in(
          'id',
          list.map((r) => r.id)
        )
        .select(SELECT);
      if (error) throw error;
      const rows = ((data || []) as AdjustRow[]).map(mapRow);
      const beforeById = new Map(list.map((r) => [r.id, mapRow(r)]));
      for (const r of rows) {
        await writeAudit({
          sessionId: session.id,
          entityType: 'adjust_line',
          entityId: r.id,
          action: action as 'submit' | 'confirm' | 'reject' | 'upload',
          actor,
          actorRole: actorRoleFromName(actor),
          before: beforeById.get(r.id),
          after: r,
          note: body.note || undefined,
        });
      }
      return NextResponse.json({ success: true, data: rows });
    }

    // Sửa nội dung 1 dòng
    if (!isAdminActor(actor) && !isKetoanName(actor)) {
      return NextResponse.json({ success: false, error: 'Không có quyền sửa' }, { status: 403 });
    }
    const row = list[0];
    if (row.status === 'da_upload' && !isAdminActor(actor)) {
      return NextResponse.json({ success: false, error: 'Dòng đã upload — chỉ Phuong được sửa lại' }, { status: 403 });
    }

    const patch: Record<string, unknown> = {
      updated_by: actor,
      updated_at: new Date().toISOString(),
    };
    if (body.qtyDeXuat !== undefined) {
      const q = parseQty(body.qtyDeXuat);
      if (!Number.isFinite(q)) {
        return NextResponse.json({ success: false, error: 'Số lượng không hợp lệ' }, { status: 400 });
      }
      patch.qty_de_xuat = q;
    }
    if (typeof body.note === 'string') patch.note = body.note.trim();
    if (typeof body.ten === 'string') patch.ten = body.ten.trim();
    if (typeof body.maHang === 'string' && body.maHang.trim()) patch.ma_hang = body.maHang.trim();
    if (typeof body.dvt === 'string') patch.dvt = body.dvt.trim() || '-';
    // Sửa nội dung → về draft nếu đang từ chối
    if (row.status === 'tu_choi') patch.status = 'draft';

    const { data, error } = await db()
      .from('adjust_lines')
      .update(patch)
      .eq('id', row.id)
      .select(SELECT)
      .maybeSingle();
    if (error) throw error;
    const after = mapRow(data as AdjustRow);
    await writeAudit({
      sessionId: session.id,
      entityType: 'adjust_line',
      entityId: row.id,
      action: 'update',
      actor,
      actorRole: actorRoleFromName(actor),
      before: mapRow(row),
      after,
    });
    return NextResponse.json({ success: true, data: after });
  } catch (error) {
    return fail(error);
  }
}

// DELETE ?id=&store=&pin=&currentUser=&sessionId=
export async function DELETE(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    const actor = (params.get('currentUser') || '').trim();
    const id = Number(params.get('id'));
    if (!store || !Number.isInteger(id) || id < 1) {
      return NextResponse.json({ success: false, error: 'Tham số không hợp lệ' }, { status: 400 });
    }
    const auth = checkAdminAccess(request, params.get('pin'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!isAdminActor(actor)) {
      return NextResponse.json({ success: false, error: 'Chỉ Admin được xóa dòng' }, { status: 403 });
    }

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });

    const { data: existing } = await db()
      .from('adjust_lines')
      .select(SELECT)
      .eq('id', id)
      .eq('session_id', session.id)
      .maybeSingle();
    if (!existing) return NextResponse.json({ success: false, error: 'Không tìm thấy' }, { status: 404 });

    const { error } = await db().from('adjust_lines').delete().eq('id', id);
    if (error) throw error;

    await writeAudit({
      sessionId: session.id,
      entityType: 'adjust_line',
      entityId: id,
      action: 'delete',
      actor,
      actorRole: actorRoleFromName(actor),
      before: mapRow(existing as AdjustRow),
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error);
  }
}
