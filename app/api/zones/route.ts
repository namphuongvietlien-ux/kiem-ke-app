import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { checkAdminAccess } from '@/lib/admin-auth';
import { isViewerName } from '@/lib/adjust-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';

export const dynamic = 'force-dynamic';

type ZoneRow = {
  location: string;
  location_label: string;
  locked: boolean;
  locked_at: string | null;
  locked_by: string | null;
  count_rows: number | string;
  item_count: number | string;
  total_qty: number | string;
  last_counted_at: string | null;
};

const mapZone = (z: ZoneRow) => ({
  location: z.location,
  locationLabel: z.location_label,
  locked: Boolean(z.locked),
  lockedAt: z.locked_at,
  lockedBy: z.locked_by,
  countRows: Number(z.count_rows),
  itemCount: Number(z.item_count),
  totalQty: Number(z.total_qty),
  lastCountedAt: z.last_counted_at,
});

/** Danh sách khu của đợt (mặc định đợt đang mở). */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store') || '';
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({ success: true, session: null, zones: [] });
    }

    const { data, error } = await db().rpc('zones_for_session', { p_session_id: session.id });
    if (error) throw error;

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      zones: ((data || []) as ZoneRow[]).map(mapZone),
    });
  } catch (error) {
    return fail(error);
  }
}

/** POST { action: 'lock' | 'unlock', store, location, pin, user } */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = String(body.action || '');
    const store = String(body.store || '');
    const location = typeof body.location === 'string' ? body.location : '';
    const user = String(body.user || '').trim() || 'admin';

    if (isViewerName(user)) {
      return NextResponse.json({ success: false, error: 'Tên admin chỉ được xem, không khóa/mở khu' }, { status: 403 });
    }
    const auth = checkAdminAccess(request, body.pin);
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    if (action === 'lock') {
      const { data, error } = await db().rpc('lock_zone', { p_store: store, p_location: location, p_by: user });
      if (error) throw error;
      return NextResponse.json({ success: true, zone: data });
    }
    if (action === 'unlock') {
      const { data, error } = await db().rpc('unlock_zone', { p_store: store, p_location: location, p_by: user });
      if (error) throw error;
      return NextResponse.json({ success: true, zone: data });
    }
    return NextResponse.json({ success: false, error: 'Hành động không hợp lệ' }, { status: 400 });
  } catch (error) {
    return fail(error);
  }
}
