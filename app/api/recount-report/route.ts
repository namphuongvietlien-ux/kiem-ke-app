import { NextResponse } from 'next/server';
import { fail } from '@/lib/supabase';
import { parseSessionId, resolveReportSession, sessionPayload } from '@/lib/session';
import { displayStoreName } from '@/lib/stores';
import { loadRecountReport } from '@/lib/recount-report-load';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Báo cáo kết quả kiểm đếm lại — chỉ đọc, không ghi tồn và không đổi số đã kiểm. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    if (!store) return NextResponse.json({ success: false, error: 'Thiếu tên kho' }, { status: 400 });

    const session = await resolveReportSession(store, parseSessionId(params.get('sessionId')));
    if (!session) {
      return NextResponse.json({
        success: true,
        store,
        storeLabel: displayStoreName(store),
        session: null,
        report: null,
      });
    }

    const report = await loadRecountReport(session.id);
    return NextResponse.json({
      success: true,
      store,
      storeLabel: displayStoreName(store),
      session: sessionPayload(session),
      report,
    });
  } catch (error) {
    return fail(error);
  }
}
