import { NextResponse } from 'next/server';
import { db, fail, getStoreId } from '@/lib/supabase';
import { checkAdminAccess } from '@/lib/admin-auth';
import { isViewerName } from '@/lib/adjust-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';
import { applyCatalog, applyCloseStock, applyStock } from '@/lib/stock-import';
import { mergeOutsideStockIntoSession } from '@/lib/outside-stock-sheet';
import { sanitizeCatalog, sanitizeStockRows } from '@/lib/import-excel';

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
  close_stock_taken_at?: string | null;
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
  closeStockTakenAt: s.close_stock_taken_at ?? null,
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

const bad = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });

// Dữ liệu import từ file Excel (đã đọc ở trình duyệt): tồn kho của 1 kho + danh mục (tùy chọn)
function readImport(body: Record<string, unknown>) {
  const stock = body.stock === undefined ? null : sanitizeStockRows(body.stock);
  const catalog = body.catalog ? sanitizeCatalog((body.catalog as Record<string, unknown>).products, (body.catalog as Record<string, unknown>).alt) : null;
  const note = [
    body.stockFileName ? `Tồn kho: ${String(body.stockFileName).slice(0, 120)}` : '',
    body.catalogFileName ? `Danh mục: ${String(body.catalogFileName).slice(0, 120)}` : '',
  ].filter(Boolean).join(' · ');
  return { stock, catalog, note };
}

// POST { action: 'open' | 'refresh' | 'catalog' | 'closeStock' | 'close' | 'cancel' | 'preflight' | 'lookupStock' | 'correctStock' | 'undoCorrectStock', store, pin, user, name?, stock?, catalog?, confirmStore?, sessionId?, maHang?, qty?, note?, auditId? }
//  open         : mở đợt mới + lưu tồn kho (+ danh mục tùy chọn)
//  refresh      : nạp lại tồn kho từ file (chỉ khi đợt chưa có dòng kiểm)
//  catalog      : chỉ cập nhật danh mục
//  closeStock   : nạp tồn kho tại thời điểm chốt (không đổi tồn lúc mở đợt)
//  close        : chốt số, khoá đợt vĩnh viễn
//  cancel       : hủy đợt đang mở (xóa số liệu). Cần confirmStore = tên đầy đủ của kho
//  preflight    : tóm tắt trước khi chốt/hủy (cũng cần PIN)
//  lookupStock  : xem tồn phần mềm 1 mã trong đợt (trước khi sửa)
//  correctStock : sửa stock.qty 1 mã (+ sync counts.sys_qty) — mọi báo cáo dùng số mới
//  undoCorrectStock : hoàn tác 1 lần correct_stock theo audit_log id (khôi phục tồn về before)
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { action, store, pin, user, name, confirmStore } = body as Record<string, string | undefined>;

    const by = String(user || '').trim() || 'admin';
    const viewer = isViewerName(by);
    if (viewer && action !== 'lookupStock') {
      return NextResponse.json(
        { success: false, error: 'Tên admin chỉ được xem, không mở đợt / sửa tồn / chốt số' },
        { status: 403 }
      );
    }
    if (!viewer) {
      const auth = checkAdminAccess(request, pin);
      if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    if (action === 'catalog') {
      const { catalog } = readImport(body);
      if (!catalog || catalog.products.length === 0) return bad('Chưa có dữ liệu danh mục hàng hóa');
      const result = await applyCatalog(catalog.products, catalog.alt);
      return NextResponse.json({ success: true, catalog: result });
    }

    if (!store || !(await getStoreId(store))) return bad('Kho không hợp lệ');

    if (action === 'open') {
      const { stock, catalog, note } = readImport(body);
      if (!stock || stock.length === 0) return bad('Chưa có dữ liệu tồn kho của kho này. Hãy chọn file tồn kho.');

      // Danh mục trước: nếu lỗi thì chưa mở đợt nào
      const catalogResult = catalog ? await applyCatalog(catalog.products, catalog.alt) : null;

      const { data: id, error } = await db().rpc('open_session', {
        p_store: store,
        p_by: by,
        p_name: name || null,
        p_taken_at: new Date().toISOString(),
      });
      if (error) throw error;

      try {
        const written = await applyStock(Number(id), stock, false);
        let outsideMerge: { outProducts: number; outStock: number; inDelta: number } | null = null;
        try {
          outsideMerge = await mergeOutsideStockIntoSession(store, Number(id));
        } catch (mergeErr) {
          console.error('mergeOutsideStockIntoSession (open):', mergeErr);
        }
        if (note) await db().from('sessions').update({ note }).eq('id', Number(id));
        return NextResponse.json({
          success: true,
          session: sessionPayload(await resolveSession(store, Number(id))),
          snapshot: { stockItems: written, outsideMerge },
          catalog: catalogResult,
        });
      } catch (loadError) {
        // Không lưu được tồn kho => bỏ đợt vừa tạo (còn trống, đang mở nên xóa được) để không kẹt kho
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

      const { stock, catalog, note } = readImport(body);
      if (!stock || stock.length === 0) return bad('Chưa có dữ liệu tồn kho của kho này. Hãy chọn file tồn kho.');

      const catalogResult = catalog ? await applyCatalog(catalog.products, catalog.alt) : null;
      const written = await applyStock(session.id, stock, true);
      let outsideMerge: { outProducts: number; outStock: number; inDelta: number } | null = null;
      try {
        outsideMerge = await mergeOutsideStockIntoSession(store, session.id);
      } catch (mergeErr) {
        console.error('mergeOutsideStockIntoSession (refresh):', mergeErr);
      }
      const { error: updateError } = await db()
        .from('sessions')
        .update({ stock_taken_at: new Date().toISOString(), ...(note ? { note } : {}) })
        .eq('id', session.id);
      if (updateError) throw updateError;
      return NextResponse.json({
        success: true,
        session: sessionPayload(await resolveSession(store, session.id)),
        snapshot: { stockItems: written, outsideMerge },
        catalog: catalogResult,
      });
    }

    if (action === 'closeStock') {
      const session = await resolveSession(store);
      if (!session) {
        return NextResponse.json({ success: false, error: 'Kho chưa có đợt kiểm kê đang mở' }, { status: 409 });
      }
      const { stock } = readImport(body);
      if (!stock || stock.length === 0) return bad('Chưa có dữ liệu tồn kho của kho này. Hãy chọn file tồn kho.');
      const written = await applyCloseStock(session.id, stock);
      return NextResponse.json({
        success: true,
        session: sessionPayload(await resolveSession(store, session.id)),
        snapshot: { closeStockItems: written },
      });
    }

    if (action === 'preflight') {
      const session = await resolveSession(store);
      if (!session) {
        return NextResponse.json({ success: false, error: 'Kho chưa có đợt kiểm kê đang mở' }, { status: 409 });
      }
      const { data, error } = await db().rpc('session_preflight', { p_session_id: session.id });
      if (error) throw error;
      return NextResponse.json({ success: true, session: sessionPayload(session), preflight: data });
    }

    if (action === 'close') {
      const { data: id, error } = await db().rpc('close_session', { p_store: store, p_by: by });
      if (error) throw error;
      return NextResponse.json({ success: true, session: sessionPayload(await resolveSession(store, Number(id))) });
    }

    if (action === 'cancel') {
      const expected = String(store || '').trim().toLowerCase();
      const typed = String(confirmStore || '').trim().toLowerCase();
      if (!typed || typed !== expected) {
        return bad('Hãy gõ đúng tên đầy đủ của kho để xác nhận hủy đợt');
      }
      const { data, error } = await db().rpc('cancel_session', { p_store: store, p_by: by });
      if (error) throw error;
      return NextResponse.json({ success: true, cancelled: data });
    }

    if (action === 'lookupStock' || action === 'correctStock') {
      const sessionId = parseSessionId(body.sessionId);
      const session = await resolveSession(store, sessionId);
      if (!session) {
        return NextResponse.json(
          { success: false, error: sessionId ? 'Không tìm thấy đợt của kho này' : 'Kho chưa có đợt đang mở' },
          { status: 409 }
        );
      }

      const maHang = String(body.maHang || '').trim();
      if (!maHang) return bad('Thiếu mã hàng');

      const { data: looked, error: lookErr } = await db().rpc('lookup_session_stock', {
        p_session_id: session.id,
        p_ma_hang: maHang,
      });
      if (lookErr) throw lookErr;
      if (!looked) {
        return NextResponse.json(
          { success: false, error: `Mã ${maHang} không có trong tồn đợt này` },
          { status: 404 }
        );
      }

      const row = looked as {
        maHang: string;
        ten: string;
        dvt: string;
        maVach: string;
        qtyHeThong: number;
        slThucTe: number | null;
        chenhLech: number | null;
        soLanDem: number;
        sessionStatus: string;
      };
      const preview = { ...row, session: sessionPayload(session) };

      if (action === 'lookupStock') {
        return NextResponse.json({ success: true, stock: preview });
      }

      const qtyRaw = body.qty;
      const qty = typeof qtyRaw === 'number' ? qtyRaw : Number(String(qtyRaw ?? '').replace(',', '.'));
      if (!Number.isFinite(qty) || qty < 0) return bad('Số tồn mới không hợp lệ (>= 0)');
      const note = String(body.note || '').trim();
      if (note.length < 5) return bad('Ghi chú lý do tối thiểu 5 ký tự (vd: sai ĐVT thùng→cái)');

      const { data, error } = await db().rpc('correct_stock_qty', {
        p_session_id: session.id,
        p_ma_hang: row.maHang,
        p_qty: qty,
        p_by: by,
        p_note: note,
      });
      if (error) throw error;

      const counted = row.soLanDem > 0;
      return NextResponse.json({
        success: true,
        correction: data,
        stock: {
          ...preview,
          qtyHeThong: qty,
          chenhLech: counted && row.slThucTe != null ? Number(row.slThucTe) - qty : null,
        },
      });
    }

    if (action === 'undoCorrectStock') {
      const sessionId = parseSessionId(body.sessionId);
      const session = await resolveSession(store, sessionId);
      if (!session) {
        return NextResponse.json(
          { success: false, error: sessionId ? 'Không tìm thấy đợt của kho này' : 'Kho chưa có đợt đang mở' },
          { status: 409 }
        );
      }
      const auditId = Number(body.auditId);
      if (!Number.isInteger(auditId) || auditId < 1) return bad('Thiếu mã nhật ký (auditId)');
      const note = String(body.note || '').trim();
      if (note.length < 5) return bad('Ghi chú lý do hoàn tác tối thiểu 5 ký tự');

      const { data: auditRow, error: auditErr } = await db()
        .from('audit_log')
        .select('id,session_id,entity_type,action')
        .eq('id', auditId)
        .maybeSingle();
      if (auditErr) throw auditErr;
      if (!auditRow || Number(auditRow.session_id) !== session.id) {
        return NextResponse.json({ success: false, error: 'Nhật ký không thuộc đợt đang chọn' }, { status: 404 });
      }
      if (auditRow.entity_type !== 'stock' || auditRow.action !== 'correct_stock') {
        return bad('Chỉ hoàn tác được nhật ký sửa tồn (correct_stock)');
      }

      const { data, error } = await db().rpc('undo_correct_stock', {
        p_audit_id: auditId,
        p_by: by,
        p_note: note,
      });
      if (error) throw error;

      const result = data as {
        maHang: string;
        ten: string;
        dvt: string;
        qtyBefore: number;
        qtyAfter: number;
        countsSynced: number;
        sessionStatus: string;
        revertsAuditId: number;
      };

      // Đảm bảo nhật ký thuộc đúng đợt đang chọn
      if (result?.maHang) {
        const { data: looked } = await db().rpc('lookup_session_stock', {
          p_session_id: session.id,
          p_ma_hang: result.maHang,
        });
        return NextResponse.json({
          success: true,
          undo: result,
          stock: looked
            ? { ...(looked as object), session: sessionPayload(session) }
            : { maHang: result.maHang, qtyHeThong: result.qtyAfter, session: sessionPayload(session) },
        });
      }
      return NextResponse.json({ success: true, undo: data });
    }

    return NextResponse.json({ success: false, error: 'Hành động không hợp lệ' }, { status: 400 });
  } catch (error) {
    return fail(error);
  }
}
