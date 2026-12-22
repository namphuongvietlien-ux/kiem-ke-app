import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { checkAdminAccess } from '@/lib/admin-auth';
import { isFullAdminName, isViewerName } from '@/lib/adjust-auth';
import { catalogEntryBlock } from '@/lib/catalog-active';
import { parseOutsidePrice } from '@/lib/outside-remember';
import { lookupRememberedOutside } from '@/lib/outside-remember-db';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';
import { suggestRecountSampleSize } from '@/lib/recount-sample';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Location sentinel for session-wide admin overrides (toàn đợt). */
export const SESSION_ADMIN_LOCATION = '__SESSION__';

/** GET ?store=&sessionId=&location= | &scope=session — trạng thái kiểm lại / mọi mã đợt. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store') || '';
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({
        success: true,
        session: null,
        suggestion: suggestRecountSampleSize(0),
        status: null,
        compare: null,
        sessionSkus: null,
      });
    }

    const { data, error } = await db().rpc('recount_status', { p_session_id: session.id });
    if (error) throw error;

    const status = data as Record<string, unknown> | null;
    const populationN = Number(status?.populationN ?? 0);
    const suggestion = suggestRecountSampleSize(populationN);

    let compare: unknown = null;
    let sessionSkus: unknown = null;
    const scope = (params.get('scope') || '').trim().toLowerCase();
    const location = params.get('location');

    if (scope === 'session' || scope === 'all') {
      const { data: rows, error: listErr } = await db().rpc('session_admin_sku_list', {
        p_session_id: session.id,
      });
      if (listErr) throw listErr;
      sessionSkus = (rows || []).map((r: Record<string, unknown>) => {
        const originalQty = Number(r.original_qty) || 0;
        const adminQty = Number(r.admin_qty);
        const effective = Number.isFinite(adminQty) ? adminQty : originalQty;
        const pct =
          Math.round(
            (Math.abs(effective - originalQty) / Math.max(Math.abs(originalQty), 0.001)) * 10000
          ) / 100;
        return {
          maHang: r.ma_hang,
          tenHang: r.ten_hang,
          dvt: r.dvt,
          isOutside: Boolean(r.is_outside),
          daKiem: Boolean(r.da_kiem),
          originalQty,
          bookQty: Number(r.book_qty) || 0,
          /** SL thực tế hiệu lực (override admin nếu có) */
          recountQty: effective,
          pctDiff: pct,
          mismatched: Math.abs(effective - originalQty) > 0.001,
          actualStockQty:
            r.actual_stock_qty == null || r.actual_stock_qty === ''
              ? null
              : Number(r.actual_stock_qty),
          hasAdminOverride: Boolean(r.has_admin_override),
          trangThai: String(r.trang_thai || ''),
          scope: 'session',
        };
      });
    } else if (location !== null) {
      const { data: rows, error: cmpErr } = await db().rpc('recount_zone_compare', {
        p_session_id: session.id,
        p_location: location,
      });
      if (cmpErr) throw cmpErr;
      compare = (rows || []).map((r: Record<string, unknown>) => ({
        maHang: r.ma_hang,
        tenHang: r.ten_hang,
        dvt: r.dvt,
        isOutside: Boolean(r.is_outside),
        originalQty: Number(r.original_qty),
        recountQty: Number(r.recount_qty),
        pctDiff: Number(r.pct_diff),
        mismatched: Boolean(r.mismatched),
        actualStockQty:
          r.actual_stock_qty == null || r.actual_stock_qty === ''
            ? null
            : Number(r.actual_stock_qty),
        hasAdminOverride: Boolean(r.has_admin_override),
        scope: 'zone',
      }));
    }

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      suggestion,
      status,
      compare,
      sessionSkus,
      sessionAdminLocation: SESSION_ADMIN_LOCATION,
    });
  } catch (error) {
    return fail(error);
  }
}

/**
 * POST actions:
 * - savePlan (Phuong + PIN): tạo/cập nhật kế hoạch mẫu
 * - start / reset / complete: mở / đếm lại từ đầu / hoàn thành khu
 * - save / saveOutside: ghi dòng kiểm lại (không đụng counts)
 * - adminEdit / adminClear (Phuong + PIN): ghi đè / xóa sửa admin (không đụng recount_counts)
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = String(body.action || '');
    const store = String(body.store || '');
    const user = String(body.user || body.userName || '').trim() || 'Không rõ';
    const location = typeof body.location === 'string' ? body.location : '';

    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    if (isViewerName(user)) {
      return NextResponse.json(
        { success: false, error: 'Tên admin chỉ được xem, không ghi kiểm lại' },
        { status: 403 }
      );
    }

    if (action === 'adminEdit' || action === 'adminClear') {
      if (!isFullAdminName(user)) {
        return NextResponse.json(
          { success: false, error: 'Chỉ Phuong được sửa số kiểm lại (admin)' },
          { status: 403 }
        );
      }
      const auth = checkAdminAccess(request, body.pin);
      if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

      const session = await resolveSession(store, parseSessionId(body.sessionId));
      if (!session) {
        return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });
      }

      const maHang = String(body.maHang || '').trim();
      const note = String(body.note || '').trim();
      const scope = String(body.scope || '').trim().toLowerCase();
      const overrideLocation =
        scope === 'session' || scope === 'all' || location === SESSION_ADMIN_LOCATION
          ? SESSION_ADMIN_LOCATION
          : location;
      if (!maHang) {
        return NextResponse.json({ success: false, error: 'Thiếu mã hàng' }, { status: 400 });
      }
      if (note.length < 5) {
        return NextResponse.json({ success: false, error: 'Ghi chú lý do tối thiểu 5 ký tự' }, { status: 400 });
      }

      if (action === 'adminClear') {
        const { data, error } = await db().rpc('admin_delete_recount_override', {
          p_session_id: session.id,
          p_location: overrideLocation,
          p_ma_hang: maHang,
          p_by: user,
          p_note: note,
        });
        if (error) throw error;
        return NextResponse.json({ success: true, result: data });
      }

      const recountRaw = body.recountQty;
      const stockRaw = body.actualStockQty;
      const recountQty =
        recountRaw === undefined || recountRaw === null || recountRaw === ''
          ? null
          : Number(recountRaw);
      const actualStockQty =
        stockRaw === undefined || stockRaw === null || stockRaw === ''
          ? null
          : Number(stockRaw);

      if (recountQty != null && (!Number.isFinite(recountQty) || recountQty < 0)) {
        return NextResponse.json({ success: false, error: 'SL kiểm lại không hợp lệ' }, { status: 400 });
      }
      if (actualStockQty != null && (!Number.isFinite(actualStockQty) || actualStockQty < 0)) {
        return NextResponse.json({ success: false, error: 'Tồn thực tế không hợp lệ' }, { status: 400 });
      }
      if (recountQty == null && actualStockQty == null) {
        return NextResponse.json(
          { success: false, error: 'Cần nhập SL kiểm lại hoặc tồn thực tế' },
          { status: 400 }
        );
      }

      const { data, error } = await db().rpc('admin_upsert_recount_override', {
        p_session_id: session.id,
        p_location: overrideLocation,
        p_ma_hang: maHang,
        p_recount_qty: recountQty,
        p_actual_stock_qty: actualStockQty,
        p_by: user,
        p_note: note,
      });
      if (error) throw error;
      return NextResponse.json({ success: true, override: data, scope: overrideLocation === SESSION_ADMIN_LOCATION ? 'session' : 'zone' });
    }

    if (action === 'savePlan') {
      if (!isFullAdminName(user)) {
        return NextResponse.json(
          { success: false, error: 'Chỉ Phuong mới tạo/chỉnh kế hoạch mẫu kiểm lại' },
          { status: 403 }
        );
      }
      const auth = checkAdminAccess(request, body.pin);
      if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

      const targetN =
        body.targetN === undefined || body.targetN === null || body.targetN === ''
          ? null
          : Number(body.targetN);
      if (targetN !== null && (!Number.isFinite(targetN) || targetN < 0)) {
        return NextResponse.json({ success: false, error: 'Số khu mẫu không hợp lệ' }, { status: 400 });
      }

      const locations = Array.isArray(body.locations)
        ? body.locations.map((x: unknown) => String(x ?? ''))
        : null;

      const { data, error } = await db().rpc('save_recount_plan', {
        p_store: store,
        p_target_n: targetN,
        p_by: user,
        p_locations: locations && locations.length ? locations : null,
      });
      if (error) throw error;
      return NextResponse.json({ success: true, plan: data });
    }

    if (action === 'start') {
      const { data, error } = await db().rpc('start_recount_zone', {
        p_store: store,
        p_location: location,
        p_by: user,
      });
      if (error) throw error;
      return NextResponse.json({ success: true, zone: data });
    }

    if (action === 'reset') {
      // Xóa số lần 2 của khu — yêu cầu Phuong + PIN để tránh mất dữ liệu kiểm lại
      if (!isFullAdminName(user)) {
        return NextResponse.json(
          { success: false, error: 'Chỉ Phuong mới được kiểm lại từ đầu (xóa số lần 2)' },
          { status: 403 }
        );
      }
      const auth = checkAdminAccess(request, body.pin);
      if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

      const { data, error } = await db().rpc('reset_recount_zone', {
        p_store: store,
        p_location: location,
        p_by: user,
      });
      if (error) throw error;
      return NextResponse.json({ success: true, zone: data });
    }

    if (action === 'complete') {
      const { data, error } = await db().rpc('complete_recount_zone', {
        p_store: store,
        p_location: location,
        p_by: user,
      });
      if (error) throw error;
      return NextResponse.json({ success: true, result: data });
    }

    if (action === 'save' || action === 'saveOutside') {
      const { clientId, barcode, name, countQty, maVach, unit, enteredQty, enteredDvt, ratio, size, price } = body;
      const qty = Number(countQty);
      if (!Number.isFinite(qty)) {
        return NextResponse.json({ success: false, error: 'Số lượng không hợp lệ' }, { status: 400 });
      }
      if (!barcode) {
        return NextResponse.json({ success: false, error: 'Thiếu mã hàng' }, { status: 400 });
      }

      const outside = action === 'saveOutside';
      let savedName = name || '';
      let savedSize = '';
      let savedPrice: number | null = null;
      let savedUnit = unit || '-';
      if (outside) {
        const blocked = await catalogEntryBlock([String(barcode), String(maVach || '')]);
        if (blocked) {
          return NextResponse.json({ success: false, error: blocked.message, stopped: true }, { status: 409 });
        }
        const remembered = await lookupRememberedOutside(store, String(barcode));
        savedName = String(name || remembered?.product.name || '').trim();
        savedSize = String(size ?? remembered?.product.size ?? '').trim();
        savedPrice = parseOutsidePrice(price) ?? remembered?.product.price ?? null;
        savedUnit = String(unit || remembered?.product.unit || 'Cái').trim() || 'Cái';
        if (!savedName) {
          return NextResponse.json({ success: false, error: 'Thiếu tên sản phẩm' }, { status: 400 });
        }
        if (!remembered) {
          if (!savedSize) {
            return NextResponse.json({ success: false, error: 'Thiếu size / phân loại' }, { status: 400 });
          }
          if (savedPrice === null) {
            return NextResponse.json({ success: false, error: 'Thiếu giá hoặc giá không hợp lệ' }, { status: 400 });
          }
        } else if (price !== undefined && price !== null && price !== '' && parseOutsidePrice(price) === null) {
          return NextResponse.json({ success: false, error: 'Giá không hợp lệ' }, { status: 400 });
        }
      }

      const entered =
        enteredQty === undefined || enteredQty === null || enteredQty === ''
          ? null
          : Number(enteredQty);
      const ratioNum =
        ratio === undefined || ratio === null || ratio === '' ? null : Number(ratio);
      if (
        (entered !== null || ratioNum !== null) &&
        (!Number.isFinite(entered as number) ||
          !Number.isFinite(ratioNum as number) ||
          (ratioNum as number) <= 0)
      ) {
        return NextResponse.json(
          { success: false, error: 'Thông tin quy đổi đơn vị không hợp lệ' },
          { status: 400 }
        );
      }

      const { data, error } = await db().rpc('add_recount_count', {
        p_client_id: UUID_RE.test(String(clientId || '')) ? clientId : null,
        p_store: store,
        p_location: location || '',
        p_ma_hang: String(barcode),
        p_ten: outside ? savedName : name || '',
        p_count_qty: qty,
        p_ma_vach: maVach || '',
        p_dvt: outside ? savedUnit : unit || '-',
        p_user: user,
        p_is_outside: outside,
        p_entered_qty: entered,
        p_entered_dvt: enteredDvt || null,
        p_ratio: ratioNum,
        p_size: outside ? savedSize : '',
        p_price: outside ? savedPrice : null,
      });
      if (error) throw error;

      return NextResponse.json({
        success: true,
        duplicate: data === null,
        message: 'Đã lưu kiểm lại thành công!',
      });
    }

    return NextResponse.json({ success: false, error: 'Hành động không hợp lệ' }, { status: 400 });
  } catch (error) {
    return fail(error);
  }
}
