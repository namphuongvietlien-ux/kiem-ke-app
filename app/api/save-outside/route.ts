import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { isViewerName } from '@/lib/adjust-auth';
import { catalogEntryBlock } from '@/lib/catalog-active';
import { parseOutsidePrice } from '@/lib/outside-remember';
import { lookupRememberedOutside } from '@/lib/outside-remember-db';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Lưu hàng NGOÀI danh mục: cùng bảng `counts`, đánh dấu is_outside = true (không còn tách nhiều sheet theo kho).
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { clientId, store, location, barcode, name, countQty, unit, userName, size, price } = body;

    if (isViewerName(String(userName || ''))) {
      return NextResponse.json({ success: false, error: 'Tên admin chỉ được xem, không ghi kiểm kê' }, { status: 403 });
    }
    const qty = Number(countQty);
    if (!Number.isFinite(qty)) {
      return NextResponse.json({ success: false, error: 'Số lượng không hợp lệ' }, { status: 400 });
    }
    if (!store || !String(barcode || '').trim()) {
      return NextResponse.json({ success: false, error: 'Thiếu kho hoặc mã vạch' }, { status: 400 });
    }

    const blocked = await catalogEntryBlock([String(barcode)]);
    if (blocked) {
      return NextResponse.json({ success: false, error: blocked.message, stopped: true }, { status: 409 });
    }

    const remembered = await lookupRememberedOutside(String(store), String(barcode));
    const savedName = String(name || remembered?.product.name || '').trim();
    const savedSize = String(size ?? remembered?.product.size ?? '').trim();
    const savedPrice = parseOutsidePrice(price) ?? remembered?.product.price ?? null;
    const savedUnit = String(unit || remembered?.product.unit || 'Cái').trim() || 'Cái';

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

    const { data, error } = await db().rpc('add_count', {
      p_client_id: UUID_RE.test(String(clientId || '')) ? clientId : null,
      p_store: store,
      p_location: location || '',
      p_ma_hang: String(barcode),
      p_ten: savedName,
      p_count_qty: qty,
      p_ma_vach: String(barcode),
      p_dvt: savedUnit,
      p_user: userName || '',
      p_is_outside: true,
      p_size: savedSize,
      p_price: savedPrice,
    });
    if (error) throw error;

    return NextResponse.json({ success: true, duplicate: data === null });
  } catch (error) {
    return fail(error);
  }
}
