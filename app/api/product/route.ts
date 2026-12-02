import { NextResponse } from 'next/server';
import { db, fail, getStoreId } from '@/lib/supabase';
import { resolveSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

type ProductRow = { ma_hang: string; ma_vach: string; ten: string; dvt: string };

// Lấy 1 sản phẩm + tồn hệ thống theo ĐỢT KIỂM KÊ đang mở của kho (ảnh chụp tồn tại thời điểm đi kiểm).
//  - ?maHang=...  : chọn từ danh sách tìm kiếm (chính xác theo mã hàng)
//  - ?code=...    : kết quả quét camera / nhập mã (mã hàng hoặc mã vạch)
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store') || '';
    const maHang = (params.get('maHang') || '').trim();
    const code = (params.get('code') || '').trim();
    if (!maHang && !code) return NextResponse.json({ success: false, error: 'Thiếu mã sản phẩm' }, { status: 400 });

    const storeId = await getStoreId(store);
    if (!storeId) return NextResponse.json({ success: false, error: 'Kho không hợp lệ' }, { status: 400 });

    const session = await resolveSession(store);
    if (!session) {
      return NextResponse.json(
        { success: false, code: 'NO_SESSION', error: 'Kho chưa có đợt kiểm kê đang mở. Hãy nhờ Admin mở đợt kiểm kê (lấy tồn kho) trước.' },
        { status: 409 }
      );
    }

    let product: ProductRow | null = null;
    // Quét mã của đơn vị khác (hộp/thùng...) => về đúng mã hàng, kèm ĐVT + tỉ lệ để hiển thị cảnh báo
    let scannedUnit: { dvt: string; ratio: number | null } | null = null;
    if (!maHang) {
      const { data: alt, error: altError } = await db().rpc('lookup_alt_barcode', { p_code: code });
      if (altError) throw altError;
      const hit = ((alt || [])[0] as { ma_hang: string; dvt: string; ty_le: number | string | null } | undefined) ?? null;
      if (hit) {
        const { data, error } = await db()
          .from('products')
          .select('ma_hang,ma_vach,ten,dvt')
          .eq('ma_hang', hit.ma_hang)
          .maybeSingle();
        if (error) throw error;
        product = data as ProductRow | null;
        if (product) scannedUnit = { dvt: hit.dvt, ratio: hit.ty_le === null ? null : Number(hit.ty_le) };
      }
    }
    if (product) {
      // đã tìm thấy qua mã vạch đơn vị khác
    } else if (maHang) {
      const { data, error } = await db()
        .from('products')
        .select('ma_hang,ma_vach,ten,dvt')
        .eq('ma_hang', maHang)
        .maybeSingle();
      if (error) throw error;
      product = data as ProductRow | null;
    } else {
      const { data, error } = await db().rpc('lookup_product', { p_code: code });
      if (error) throw error;
      product = ((data || [])[0] as ProductRow | undefined) ?? null;
    }

    if (!product) return NextResponse.json({ success: true, found: false });

    const { data: stock, error: stockError } = await db()
      .from('stock')
      .select('qty,ten,dvt')
      .eq('session_id', session.id)
      .eq('ma_hang', product.ma_hang)
      .maybeSingle();
    if (stockError) throw stockError;

    return NextResponse.json({
      success: true,
      found: true,
      product: {
        maHang: product.ma_hang,
        barcode: product.ma_vach,
        // Ưu tiên tên/ĐVT đã chụp cùng ảnh chụp tồn của đợt
        name: stock?.ten || product.ten,
        unit: stock?.dvt || product.dvt || '-',
        sysQty: Number(stock?.qty ?? 0),
        scannedUnit,
      },
    });
  } catch (error) {
    return fail(error);
  }
}
