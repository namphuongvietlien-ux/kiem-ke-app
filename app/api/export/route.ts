import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess } from '@/lib/admin-auth';
import { parseSessionId, resolveReportSession, sessionPayload } from '@/lib/session';
import { summarizeRows, type ExportCountRow, type ExportReportRow } from '@/lib/export-report';
import { loadWebProductMeta } from '@/lib/web-product-meta';
import {
  applySurplusSalesToReportRows,
  type SurplusSaleWorkspacePayload,
} from '@/lib/surplus-sale';

export const dynamic = 'force-dynamic';

type ReportRow = {
  ma_hang: string;
  ten_hang: string;
  dvt: string;
  sl_he_thong: number | string;
  sl_thuc_te: number | string | null;
  chenh_lech: number | string | null;
  trang_thai: string;
  da_kiem: boolean;
  ngoai_danh_muc: boolean;
  so_lan_dem: number;
  so_nguoi_dem: number;
  ghi_chu: string | null;
  ton_luc_chot: number | string | null;
  chenh_lech_so_voi_chot: number | string | null;
  can_dem_lai: boolean;
};

type CountRow = {
  counted_at: string;
  location: string;
  ma_hang: string;
  ten: string;
  sys_qty: number | string;
  count_qty: number | string;
  dvt: string;
  ma_vach: string;
  user_name: string;
  is_outside: boolean;
  entered_qty: number | string | null;
  entered_dvt: string | null;
  ratio: number | string | null;
};

const numOrNull = (v: number | string | null | undefined): number | null =>
  v === null || v === undefined || v === '' ? null : Number(v);

// Báo cáo chênh lệch v2 (cần PIN quản trị). Xem docs/CORE_LOGIC.md mục 5 và 8.
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store');
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên cửa hàng' }, { status: 400 });

    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveReportSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Kho chưa có đợt kiểm kê nào để xuất báo cáo' }, { status: 404 });
    }

    const PAGE = 1000;
    const rows: ExportReportRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db()
        .rpc('report', { p_session_id: session.id })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const page = (data || []) as ReportRow[];
      for (const r of page) {
        rows.push({
          maHang: r.ma_hang,
          tenHang: r.ten_hang,
          dvt: r.dvt,
          slHeThong: Number(r.sl_he_thong),
          slThucTe: numOrNull(r.sl_thuc_te),
          chenhLech: numOrNull(r.chenh_lech),
          trangThai: r.trang_thai,
          daKiem: Boolean(r.da_kiem),
          ngoaiDanhMuc: Boolean(r.ngoai_danh_muc),
          soLanDem: Number(r.so_lan_dem || 0),
          soNguoiDem: Number(r.so_nguoi_dem || 0),
          ghiChu: r.ghi_chu || '',
          tonLucChot: numOrNull(r.ton_luc_chot),
          chenhLechSoVoiChot: numOrNull(r.chenh_lech_so_voi_chot),
          canDemLai: Boolean(r.can_dem_lai),
        });
      }
      if (page.length < PAGE) break;
    }

    const counts: ExportCountRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db()
        .from('counts')
        .select('counted_at,location,ma_hang,ten,sys_qty,count_qty,dvt,ma_vach,user_name,is_outside,entered_qty,entered_dvt,ratio')
        .eq('session_id', session.id)
        .order('counted_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const page = (data || []) as CountRow[];
      for (const c of page) {
        counts.push({
          time: new Date(c.counted_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }),
          location: c.location || '',
          maHang: c.ma_hang,
          tenHang: c.ten,
          slHeThong: Number(c.sys_qty),
          slThucTe: Number(c.count_qty),
          dvt: c.dvt,
          maVach: c.ma_vach || '',
          userName: c.user_name || '',
          isOutside: Boolean(c.is_outside),
          enteredQty: numOrNull(c.entered_qty),
          enteredDvt: c.entered_dvt || '',
          ratio: numOrNull(c.ratio),
        });
      }
      if (page.length < PAGE) break;
    }

    // close_stock_taken_at có thể chưa có trong sessionPayload cũ
    const { data: sessExtra } = await db()
      .from('sessions')
      .select('close_stock_taken_at')
      .eq('id', session.id)
      .maybeSingle();

    // Meta nhóm/giá từ catalog web (public.products) — cùng project Supabase
    const maList = [...new Set(rows.map((r) => r.maHang).filter(Boolean))];
    const maVachByHang = new Map<string, string>();
    for (let i = 0; i < maList.length; i += 500) {
      const chunk = maList.slice(i, i + 500);
      const { data: prods } = await db().from('products').select('ma_hang,ma_vach').in('ma_hang', chunk);
      for (const p of prods || []) {
        maVachByHang.set(p.ma_hang, p.ma_vach || '');
      }
    }
    // Bổ sung mã vạch từ dòng đếm nếu thiếu
    for (const c of counts) {
      if (c.maHang && c.maVach && !maVachByHang.get(c.maHang)) maVachByHang.set(c.maHang, c.maVach);
    }

    let productMeta: Record<
      string,
      { nhom: string; giaVon: number | null; categoryGroup?: string | null; skuIndustry?: string | null }
    > = {};
    let metaStats = { matched: 0, withPrice: 0, withNhom: 0 };
    try {
      const loaded = await loadWebProductMeta(
        maList.map((maHang) => ({ maHang, maVach: maVachByHang.get(maHang) || '' }))
      );
      productMeta = loaded.meta;
      metaStats = loaded.stats;
    } catch (e) {
      console.error('web product meta:', e);
    }

    // Áp SL bán dư đã lưu (/ban-du) vào báo cáo — trừ khi skipBanDu=1 (trang chọn bán cần số gốc).
    const skipBanDu =
      params.get('skipBanDu') === '1' ||
      params.get('skipBanDu') === 'true' ||
      params.get('rawBanDu') === '1';
    let banDu = { applied: 0, totalQty: 0, skipped: skipBanDu };
    let outRows = rows;
    if (!skipBanDu) {
      try {
        const { data: ws } = await db()
          .from('surplus_sale_workspace')
          .select('payload')
          .eq('session_id', session.id)
          .maybeSingle();
        const payload = (ws?.payload || null) as SurplusSaleWorkspacePayload | null;
        const adj = applySurplusSalesToReportRows(rows, payload);
        outRows = adj.rows;
        banDu = { applied: adj.applied, totalQty: adj.totalQty, skipped: false };
      } catch (e) {
        console.error('ban-du apply on export:', e);
      }
    }

    return NextResponse.json({
      success: true,
      session: {
        ...sessionPayload(session),
        closeStockTakenAt: (sessExtra as { close_stock_taken_at?: string | null } | null)?.close_stock_taken_at ?? null,
      },
      data: outRows,
      counts,
      summary: summarizeRows(outRows),
      productMeta,
      metaStats,
      metaSource: 'public.products (web)',
      banDu,
    });
  } catch (error) {
    return fail(error);
  }
}
