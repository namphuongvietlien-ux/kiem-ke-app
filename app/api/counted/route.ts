import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { parseSessionId, resolveSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Số lượng đã kiểm của 1 mã trong đợt (mặc định: đợt đang mở của kho) + những ai đã kiểm
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = params.get('store');
    const code = params.get('code');
    if (!store || !code) return NextResponse.json({ success: true, totalCounted: 0, countedBy: '' });

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) return NextResponse.json({ success: true, totalCounted: 0, countedBy: '' });

    const { data, error } = await db().rpc('counted', { p_session_id: session.id, p_code: code });
    if (error) throw error;

    const row = (data || [])[0] as { total: number | string; counted_by: string; n?: number | string } | undefined;
    return NextResponse.json({
      success: true,
      totalCounted: Number(row?.total ?? 0),
      countedBy: row?.counted_by ?? '',
      countRows: Number(row?.n ?? 0),
    });
  } catch (error) {
    return fail(error);
  }
}
