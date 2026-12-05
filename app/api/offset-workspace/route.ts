import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { checkAdminAccess } from '@/lib/admin-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Payload = Record<string, unknown>;

// GET ?store=&sessionId=&pin=  — tải workspace đã lưu của đợt
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu kho' }, { status: 400 });

    const auth = checkAdminAccess(request, params.get('pin'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });
    }

    const { data, error } = await db()
      .from('offset_workspace')
      .select('session_id,payload,updated_at,updated_by')
      .eq('session_id', session.id)
      .maybeSingle();
    if (error) throw error;

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      exists: Boolean(data),
      payload: (data?.payload as Payload) || {},
      updatedAt: data?.updated_at ?? null,
      updatedBy: data?.updated_by ?? null,
    });
  } catch (error) {
    return fail(error);
  }
}

// PUT { store, sessionId?, pin, currentUser, payload }
export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const store = String(body.store || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu kho' }, { status: 400 });

    const auth = checkAdminAccess(request, body.pin);
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(body.sessionId));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });
    }

    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    const updatedBy = String(body.currentUser || '').trim() || null;

    const { data, error } = await db()
      .from('offset_workspace')
      .upsert(
        {
          session_id: session.id,
          payload,
          updated_at: new Date().toISOString(),
          updated_by: updatedBy,
        },
        { onConflict: 'session_id' }
      )
      .select('session_id,updated_at,updated_by')
      .maybeSingle();
    if (error) throw error;

    return NextResponse.json({
      success: true,
      sessionId: session.id,
      updatedAt: data?.updated_at ?? null,
      updatedBy: data?.updated_by ?? null,
    });
  } catch (error) {
    return fail(error);
  }
}
