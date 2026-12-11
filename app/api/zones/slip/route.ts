import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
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

type CountEnrich = {
  ma_hang: string;
  location: string | null;
  sys_qty: number | string | null;
  count_qty: number | string | null;
  counted_at: string;
  user_name: string | null;
  is_outside: boolean | null;
};

/** Phiếu recheck / biên bản theo khu — xem tự do (không PIN). Khóa/mở khóa khu vẫn cần PIN ở POST /api/zones. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store') || '';
    const location = params.get('location') ?? '';
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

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

    // Bổ sung tồn sổ + thời gian từng lượt để in biên bản theo vị trí (không cần đổi RPC).
    const PAGE = 1000;
    const enrich: CountEnrich[] = [];
    const locKey = location || '';
    for (let from = 0; ; from += PAGE) {
      let q = db()
        .from('counts')
        .select('ma_hang,location,sys_qty,count_qty,counted_at,user_name,is_outside')
        .eq('session_id', session.id)
        .order('counted_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      // Khớp chuỗi vị trí panel trả về; chuỗi rỗng gồm null/''.
      if (locKey) q = q.eq('location', locKey);
      else q = q.or('location.eq.,location.is.null');
      const { data: page, error: countErr } = await q;
      if (countErr) throw countErr;
      const rows = (page || []) as CountEnrich[];
      enrich.push(...rows);
      if (rows.length < PAGE) break;
    }

    type Agg = {
      sysQty: number;
      times: string[];
      users: string[];
      qty: number;
    };
    const byKey = new Map<string, Agg>();
    for (const c of enrich) {
      const key = `${c.is_outside ? '1' : '0'}|${c.ma_hang}`;
      let agg = byKey.get(key);
      if (!agg) {
        agg = { sysQty: Number(c.sys_qty) || 0, times: [], users: [], qty: 0 };
        byKey.set(key, agg);
      }
      agg.qty += Number(c.count_qty) || 0;
      if (c.sys_qty != null && !Number.isNaN(Number(c.sys_qty))) agg.sysQty = Number(c.sys_qty);
      if (c.user_name) agg.users.push(c.user_name);
      agg.times.push(
        new Date(c.counted_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })
      );
    }

    const uniqueJoin = (values: string[]) => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const v of values) {
        const t = v.trim();
        if (!t) continue;
        const k = t.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(t);
      }
      return out.join(', ');
    };

    const rows = ((data || []) as SlipRow[]).map((r, i) => {
      const key = `${r.is_outside ? '1' : '0'}|${r.ma_hang}`;
      const agg = byKey.get(key);
      let thoiGianKiem = '';
      if (agg?.times.length === 1) thoiGianKiem = agg.times[0];
      else if (agg && agg.times.length > 1) thoiGianKiem = `${agg.times[0]} → ${agg.times[agg.times.length - 1]}`;

      return {
        stt: i + 1,
        maHang: r.ma_hang,
        tenHang: r.ten_hang,
        dvt: r.dvt,
        maVach: r.ma_vach || '',
        slThucTe: Number(r.sl_thuc_te),
        slHeThong: agg?.sysQty ?? 0,
        soLanDem: Number(r.so_lan_dem),
        nguoiDem: r.nguoi_dem || uniqueJoin(agg?.users || []),
        lanDemCuoi: r.lan_dem_cuoi,
        thoiGianKiem,
        isOutside: Boolean(r.is_outside),
        recheckQty: '',
        recheckNote: '',
      };
    });

    const countRows = enrich.map((c) => ({
      time: new Date(c.counted_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }),
      location: c.location || '',
      maHang: c.ma_hang,
      tenHang: '',
      slHeThong: Number(c.sys_qty) || 0,
      slThucTe: Number(c.count_qty) || 0,
      dvt: '',
      maVach: '',
      userName: c.user_name || '',
      isOutside: Boolean(c.is_outside),
      enteredQty: null as number | null,
      enteredDvt: '',
      ratio: null as number | null,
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
      counts: countRows,
    });
  } catch (error) {
    return fail(error);
  }
}
