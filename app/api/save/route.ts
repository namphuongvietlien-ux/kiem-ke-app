import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Lưu 1 dòng kiểm kê (hàng trong danh mục). Tồn hệ thống do database tự tính.
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { clientId, store, location, barcode, name, countQty, maVach, unit, userName } = body;

    const qty = Number(countQty);
    if (!Number.isFinite(qty)) {
      return NextResponse.json({ success: false, error: 'Số lượng không hợp lệ' }, { status: 400 });
    }
    if (!store || !barcode) {
      return NextResponse.json({ success: false, error: 'Thiếu kho hoặc mã hàng' }, { status: 400 });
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
    });
    if (error) throw error;

    // data = null nghĩa là clientId này đã được lưu trước đó (app gửi lại) -> vẫn coi là thành công
    return NextResponse.json({ success: true, duplicate: data === null, message: 'Đã lưu kiểm kê thành công!' });
  } catch (error) {
    return fail(error);
  }
}
