import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess, checkAdminAccess } from '@/lib/admin-auth';
import { isFullAdminName, isViewerName } from '@/lib/adjust-auth';
import { parseSessionId, resolveSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

type MetaRow = {
  location: string;
  so_bb: string;
  dia_chi: string;
  ngay_kiem: string;
  gio_kiem: string;
  pham_vi: string;
  cut_off: string;
  chung_tu_cuoi: string;
  ten_giam_sat: string;
  ten_ql_ch: string;
  ten_nv_kiem: string;
  ten_ketoan: string;
  nguoi_giai_trinh: string;
  ngay_gui: string;
  nguyen_nhan_chinh: string;
  bien_phap_1: string;
  bien_phap_2: string;
  bien_phap_3: string;
  de_xuat_trach_nhiem: string;
  updated_by: string;
  updated_at: string;
};

type LineRow = {
  location: string;
  ma_hang: string;
  is_outside: boolean;
  nhom_nguyen_nhan: string;
  giai_trinh_ch: string;
  phuong_an: string;
  so_chung_tu: string;
  ghi_chu_kho: string;
  updated_by: string;
  updated_at: string;
};

function mapMeta(r: MetaRow | null) {
  if (!r) return null;
  return {
    location: r.location || '',
    soBb: r.so_bb || '',
    diaChi: r.dia_chi || '',
    ngayKiem: r.ngay_kiem || '',
    gioKiem: r.gio_kiem || '',
    phamVi: r.pham_vi || '',
    cutOff: r.cut_off || '',
    chungTuCuoi: r.chung_tu_cuoi || '',
    tenGiamSat: r.ten_giam_sat || '',
    tenQlCh: r.ten_ql_ch || '',
    tenNvKiem: r.ten_nv_kiem || '',
    tenKetoan: r.ten_ketoan || '',
    nguoiGiaiTrinh: r.nguoi_giai_trinh || '',
    ngayGui: r.ngay_gui || '',
    nguyenNhanChinh: r.nguyen_nhan_chinh || '',
    bienPhap1: r.bien_phap_1 || '',
    bienPhap2: r.bien_phap_2 || '',
    bienPhap3: r.bien_phap_3 || '',
    deXuatTrachNhiem: r.de_xuat_trach_nhiem || '',
    updatedBy: r.updated_by || '',
    updatedAt: r.updated_at || '',
  };
}

function mapLine(r: LineRow) {
  return {
    location: r.location || '',
    maHang: r.ma_hang,
    isOutside: Boolean(r.is_outside),
    nhomNguyenNhan: r.nhom_nguyen_nhan || '',
    giaiTrinhCh: r.giai_trinh_ch || '',
    phuongAn: r.phuong_an || '',
    soChungTu: r.so_chung_tu || '',
    ghiChuKho: r.ghi_chu_kho || '',
    updatedBy: r.updated_by || '',
    updatedAt: r.updated_at || '',
  };
}

/** Phuong (PIN) hoặc tên admin được sửa giải trình theo yêu cầu. */
function allowGiaiTrinhWrite(request: Request, pin: unknown, userName: unknown) {
  const name = String(userName || '');
  if (isViewerName(name)) return { ok: true as const };
  if (isFullAdminName(name)) return checkAdminAccess(request, pin);
  return { ok: false as const, status: 403, error: 'Chỉ Phuong hoặc admin được sửa giải trình biên bản' };
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store') || '';
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy đợt kiểm kê' }, { status: 404 });
    }

    const location = params.get('location') ?? '';

    const [{ data: meta, error: metaErr }, { data: lines, error: lineErr }] = await Promise.all([
      db()
        .from('bien_ban_meta')
        .select('*')
        .eq('session_id', session.id)
        .eq('location', location)
        .maybeSingle(),
      db().from('bien_ban_line_notes').select('*').eq('session_id', session.id).eq('location', location),
    ]);
    if (metaErr) throw metaErr;
    if (lineErr) throw lineErr;

    return NextResponse.json({
      success: true,
      sessionId: session.id,
      location,
      meta: mapMeta((meta || null) as MetaRow | null),
      lines: ((lines || []) as LineRow[]).map(mapLine),
    });
  } catch (error) {
    return fail(error);
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const store = String(body.store || '');
    const user = String(body.user || '');
    const pin = body.pin;
    const location = String(body.location ?? '');

    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    const auth = allowGiaiTrinhWrite(request, pin, user);
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(body.sessionId != null ? String(body.sessionId) : null));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy đợt kiểm kê' }, { status: 404 });
    }

    const metaIn = body.meta || {};
    const linesIn = Array.isArray(body.lines) ? body.lines : [];
    const now = new Date().toISOString();

    const metaPayload = {
      session_id: session.id,
      location,
      so_bb: String(metaIn.soBb || ''),
      dia_chi: String(metaIn.diaChi || ''),
      ngay_kiem: String(metaIn.ngayKiem || ''),
      gio_kiem: String(metaIn.gioKiem || ''),
      pham_vi: String(metaIn.phamVi || ''),
      cut_off: String(metaIn.cutOff || ''),
      chung_tu_cuoi: String(metaIn.chungTuCuoi || ''),
      ten_giam_sat: String(metaIn.tenGiamSat || ''),
      ten_ql_ch: String(metaIn.tenQlCh || ''),
      ten_nv_kiem: String(metaIn.tenNvKiem || ''),
      ten_ketoan: String(metaIn.tenKetoan || ''),
      nguoi_giai_trinh: String(metaIn.nguoiGiaiTrinh || ''),
      ngay_gui: String(metaIn.ngayGui || ''),
      nguyen_nhan_chinh: String(metaIn.nguyenNhanChinh || ''),
      bien_phap_1: String(metaIn.bienPhap1 || ''),
      bien_phap_2: String(metaIn.bienPhap2 || ''),
      bien_phap_3: String(metaIn.bienPhap3 || ''),
      de_xuat_trach_nhiem: String(metaIn.deXuatTrachNhiem || ''),
      updated_by: user,
      updated_at: now,
    };

    const { error: upsertMetaErr } = await db()
      .from('bien_ban_meta')
      .upsert(metaPayload, { onConflict: 'session_id,location' });
    if (upsertMetaErr) throw upsertMetaErr;

    if (linesIn.length) {
      const payloads = linesIn
        .filter((l: { maHang?: string }) => l?.maHang)
        .map((l: {
          maHang: string;
          isOutside?: boolean;
          nhomNguyenNhan?: string;
          giaiTrinhCh?: string;
          phuongAn?: string;
          soChungTu?: string;
          ghiChuKho?: string;
        }) => ({
          session_id: session.id,
          location,
          ma_hang: String(l.maHang),
          is_outside: Boolean(l.isOutside),
          nhom_nguyen_nhan: String(l.nhomNguyenNhan || ''),
          giai_trinh_ch: String(l.giaiTrinhCh || ''),
          phuong_an: String(l.phuongAn || ''),
          so_chung_tu: String(l.soChungTu || ''),
          ghi_chu_kho: String(l.ghiChuKho || ''),
          updated_by: user,
          updated_at: now,
        }));

      // upsert từng batch
      for (let i = 0; i < payloads.length; i += 200) {
        const chunk = payloads.slice(i, i + 200);
        const { error } = await db()
          .from('bien_ban_line_notes')
          .upsert(chunk, { onConflict: 'session_id,location,ma_hang,is_outside' });
        if (error) throw error;
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error);
  }
}
