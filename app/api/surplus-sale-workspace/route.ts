import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess, checkAdminAccess } from '@/lib/admin-auth';
import { isViewerName } from '@/lib/adjust-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';
import { actorRoleFromName, writeAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

type Payload = Record<string, unknown>;

// GET ?store=&sessionId=&pin=&user=
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu kho' }, { status: 400 });

    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });
    }

    const { data, error } = await db()
      .from('surplus_sale_workspace')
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

    if (isViewerName(String(body.currentUser || ''))) {
      return NextResponse.json(
        { success: false, error: 'Tên admin chỉ được xem, không lưu bán dư' },
        { status: 403 }
      );
    }
    const auth = checkAdminAccess(request, body.pin);
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(body.sessionId));
    if (!session) {
      return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });
    }

    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
    const updatedBy = String(body.currentUser || '').trim() || null;

    const { data: prev } = await db()
      .from('surplus_sale_workspace')
      .select('payload,updated_by,updated_at')
      .eq('session_id', session.id)
      .maybeSingle();

    const { data, error } = await db()
      .from('surplus_sale_workspace')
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

    const lines = Array.isArray((payload as { lines?: unknown[] }).lines)
      ? (payload as { lines: unknown[] }).lines
      : [];
    const selectedCount = lines.filter(
      (l) => l && typeof l === 'object' && Boolean((l as { selected?: boolean }).selected)
    ).length;

    await writeAudit({
      sessionId: session.id,
      entityType: 'surplus_sale_workspace',
      entityId: session.id,
      action: 'save_workspace',
      actor: updatedBy || 'unknown',
      actorRole: actorRoleFromName(updatedBy || ''),
      before: prev
        ? {
            updatedBy: prev.updated_by,
            updatedAt: prev.updated_at,
          }
        : null,
      after: {
        updatedBy: data?.updated_by,
        updatedAt: data?.updated_at,
        selectedCount,
      },
      note: `Lưu bán dư thiếu tồn: ${selectedCount} mã chọn`,
    });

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
