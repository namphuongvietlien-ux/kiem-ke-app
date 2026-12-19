import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { isViewerName } from '@/lib/adjust-auth';
import { catalogEntryBlock } from '@/lib/catalog-active';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Lưu 1 dòng kiểm kê (hàng trong danh mục). countQty phải là đơn vị CƠ SỞ.
// Nếu nhập theo đơn vị phụ: gửi thêm enteredQty, enteredDvt, ratio (countQty = enteredQty × ratio).
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { clientId, store, location, barcode, name, countQty, maVach, unit, userName, enteredQty, enteredDvt, ratio } = body;

    if (isViewerName(String(userName || ''))) {
      return NextResponse.json({ success: false, error: 'Tên admin chỉ được xem, không ghi kiểm kê' }, { status: 403 });
    }
    const qty = Number(countQty);
    if (!Number.isFinite(qty)) {
      return NextResponse.json({ success: false, error: 'Số lượng không hợp lệ' }, { status: 400 });
    }
    if (!store || !barcode) {
      return NextResponse.json({ success: false, error: 'Thiếu kho hoặc mã hàng' }, { status: 400 });
    }

    const blocked = await catalogEntryBlock([String(barcode), String(maVach || '')]);
    if (blocked) {
      return NextResponse.json({ success: false, error: blocked.message, stopped: true }, { status: 409 });
    }

    const entered = enteredQty === undefined || enteredQty === null || enteredQty === '' ? null : Number(enteredQty);
    const ratioNum = ratio === undefined || ratio === null || ratio === '' ? null : Number(ratio);
    if ((entered !== null || ratioNum !== null) && (!Number.isFinite(entered as number) || !Number.isFinite(ratioNum as number) || (ratioNum as number) <= 0)) {
      return NextResponse.json({ success: false, error: 'Thông tin quy đổi đơn vị không hợp lệ' }, { status: 400 });
    }

    const { data, error } = await db().rpc('add_count', {
      p_client_id: UUID_RE.test(String(clientId || '')) ? clientId : null,
      p_store: store,
      p_location: location || '',
      p_ma_hang: String(barcode),
      p_ten: name || '',
      p_count_qty: qty,
      p_ma_vach: maVach || '',
      p_dvt: unit || '-',
      p_user: userName || '',
      p_is_outside: false,
      p_entered_qty: entered,
      p_entered_dvt: enteredDvt || null,
      p_ratio: ratioNum,
    });
    if (error) throw error;

    return NextResponse.json({ success: true, duplicate: data === null, message: 'Đã lưu kiểm kê thành công!' });
  } catch (error) {
    return fail(error);
  }
}
