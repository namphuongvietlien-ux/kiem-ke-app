import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess } from '@/lib/admin-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';

export const dynamic = 'force-dynamic';

type AuditRow = {
  id: number;
  session_id: number;
  entity_type: string;
  entity_id: string;
  action: string;
  actor: string;
  actor_role: string;
  before_data: unknown;
  after_data: unknown;
  note: string | null;
  created_at: string;
};

// GET ?store=&sessionId=&pin=&entityType=&entityId=&limit=
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu kho' }, { status: 400 });
    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) return NextResponse.json({ success: false, error: 'Không tìm thấy đợt' }, { status: 404 });

    const limit = Math.min(Math.max(Number(params.get('limit') || 200), 1), 1000);
    let q = db()
      .from('audit_log')
      .select('id,session_id,entity_type,entity_id,action,actor,actor_role,before_data,after_data,note,created_at')
      .eq('session_id', session.id)
      .order('created_at', { ascending: false })
      .limit(limit);

    const entityType = (params.get('entityType') || '').trim();
    const entityId = (params.get('entityId') || '').trim();
    if (entityType) q = q.eq('entity_type', entityType);
    if (entityId) q = q.eq('entity_id', entityId);

    const { data, error } = await q;
    if (error) throw error;

    const rows = ((data || []) as AuditRow[]).map((r) => ({
      id: r.id,
      sessionId: r.session_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      action: r.action,
      actor: r.actor,
      actorRole: r.actor_role,
      before: r.before_data,
      after: r.after_data,
      note: r.note || '',
      createdAt: r.created_at,
      time: new Date(r.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }),
    }));

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      data: rows,
      total: rows.length,
    });
  } catch (error) {
    return fail(error);
  }
}
