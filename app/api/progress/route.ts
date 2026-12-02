import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Tiến độ của 1 đợt kiểm kê (mặc định: đợt đang mở của kho), so với ảnh chụp tồn của chính đợt đó
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store');
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên cửa hàng' }, { status: 400 });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) return NextResponse.json({ success: true, data: null, session: null });

    const { data, error } = await db().rpc('progress', { p_session_id: session.id });
    if (error) throw error;

    const p = (data || {}) as Record<string, number>;
    const totalItems = Number(p.totalItems || 0);
    const checkedItems = Number(p.checkedItems || 0);
    const validChecked = Number(p.validChecked || 0);

    let percent = 0;
    if (totalItems > 0) percent = Math.min(100, Math.round((validChecked / totalItems) * 100));
    else if (checkedItems > 0) percent = 100;

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      data: {
        totalItems,
        checkedItems,
        percent,
        matchCount: Number(p.matchCount || 0),
        diffCount: Number(p.diffCount || 0),
        totalSystemQty: Number(p.totalSystemQty || 0),
        totalCheckedQty: Number(p.totalCheckedQty || 0),
      },
    });
  } catch (error) {
    return fail(error);
  }
}
