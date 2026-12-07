import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess } from '@/lib/admin-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';
import { displayStoreName } from '@/lib/stores';

export const dynamic = 'force-dynamic';

type SlipRow = {
  ma_hang: string;
  ten_hang: string;
  dvt: string;
  ma_vach: string;
  sl_thuc_te: number | string;
  so_lan_dem: number;
  nguoi_dem: string;
  lan_dem_cuoi: string | null;
  is_outside: boolean;
};

type ZoneRow = {
  location: string;
  location_label: string;
  locked: boolean;
  locked_at: string | null;
  locked_by: string | null;
};

/** Phiếu recheck theo khu — cần PIN. ?store=&location=&sessionId=&pin= */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store') || '';
    const location = params.get('location') ?? '';
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy đợt kiểm kê' }, { status: 404 });
    }

    const [{ data, error }, zonesRes] = await Promise.all([
      db().rpc('zone_slip', { p_session_id: session.id, p_location: location }),
      db().rpc('zones_for_session', { p_session_id: session.id }),
    ]);
    if (error) throw error;
    if (zonesRes.error) throw zonesRes.error;

    const zone = ((zonesRes.data || []) as ZoneRow[]).find((z) => (z.location || '') === (location || ''));
    const locationLabel = zone?.location_label || (location.trim() ? location : '(Không có vị trí)');

    const rows = ((data || []) as SlipRow[]).map((r, i) => ({
      stt: i + 1,
      maHang: r.ma_hang,
      tenHang: r.ten_hang,
      dvt: r.dvt,
      maVach: r.ma_vach || '',
      slThucTe: Number(r.sl_thuc_te),
      soLanDem: Number(r.so_lan_dem),
      nguoiDem: r.nguoi_dem || '',
      lanDemCuoi: r.lan_dem_cuoi,
      isOutside: Boolean(r.is_outside),
      recheckQty: '',
      recheckNote: '',
    }));

    return NextResponse.json({
      success: true,
      meta: {
        store,
        storeLabel: displayStoreName(store),
        session: sessionPayload(session),
        location,
        locationLabel,
        locked: Boolean(zone?.locked),
        lockedAt: zone?.locked_at ?? null,
        lockedBy: zone?.locked_by ?? null,
        itemCount: rows.length,
        totalQty: rows.reduce((s, r) => s + r.slThucTe, 0),
        printedAt: new Date().toISOString(),
      },
      rows,
    });
  } catch (error) {
    return fail(error);
  }
}
