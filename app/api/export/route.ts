import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';

export const dynamic = 'force-dynamic';

type ReportRow = {
  ma_hang: string;
  ten_hang: string;
  dvt: string;
  sl_he_thong: number | string;
  sl_thuc_te: number | string;
  chenh_lech: number | string;
  trang_thai: string;
};

// Báo cáo chênh lệch của 1 đợt kiểm kê (mặc định: đợt đang mở của kho), tính trên ảnh chụp tồn của chính đợt đó
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store');
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên cửa hàng' }, { status: 400 });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Kho chưa có đợt kiểm kê nào để xuất báo cáo' }, { status: 404 });
    }

    // PostgREST giới hạn số dòng mỗi lần trả về (mặc định 1000) -> đọc theo từng trang
    const PAGE = 1000;
    const rows: ReportRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db()
        .rpc('report', { p_session_id: session.id })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const page = (data || []) as ReportRow[];
      rows.push(...page);
      if (page.length < PAGE) break;
    }

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      data: rows.map((r) => ({
        maHang: r.ma_hang,
        tenHang: r.ten_hang,
        dvt: r.dvt,
        slHeThong: Number(r.sl_he_thong),
        slThucTe: Number(r.sl_thuc_te),
        chenhLech: Number(r.chenh_lech),
        trangThai: r.trang_thai,
      })),
    });
  } catch (error) {
    return fail(error);
  }
}
