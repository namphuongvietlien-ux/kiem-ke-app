import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { loadPanoramaRawData } from '@/lib/panorama-data';
import { buildPanoramaReport } from '@/lib/panorama-report';
import { Q7_COUNT_STORE } from '@/lib/q7-discrepancy';
import { resolveReportSession } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Báo cáo tổng hợp chỉ đọc — dùng cho trang nhanh và tạo file tải. */
export async function GET(request: Request) {
  try {
    const raw = await loadPanoramaRawData();
    const q7Session = await resolveReportSession(Q7_COUNT_STORE.name, null);
    let progress: { percent: number; matchCount: number; diffCount: number } | null = null;
    if (q7Session) {
      const { data } = await db().rpc('progress', { p_session_id: q7Session.id });
      const p = (data || {}) as Record<string, number>;
      const totalItems = Number(p.totalItems || 0);
      const validChecked = Number(p.validChecked || 0);
      let percent = 0;
      if (totalItems > 0) percent = Math.min(100, Math.round((validChecked / totalItems) * 100));
      progress = {
        percent,
        matchCount: Number(p.matchCount || 0),
        diffCount: Number(p.diffCount || 0),
      };
    }

    const report = buildPanoramaReport(raw, progress);
    const url = new URL(request.url);
    if (url.searchParams.get('format') === 'summary') {
      return NextResponse.json({
        success: true,
        generatedAt: report.generatedAt,
        reportDateLabel: report.reportDateLabel,
        branchSummaries: report.branchSummaries,
        causes: report.causes,
        salesMeta: report.salesMeta,
        priceNote: report.priceNote,
        excludedLineCount: report.excludedLineCount,
        excludedAmountTotal: report.excludedAmountTotal,
        excludedMoneyLines: report.excludedMoneyLines,
        unitPriceAudit: report.unitPriceAudit,
        q7ProgressPercent: report.q7ProgressPercent,
        q7CountedSku: report.q7CountedSku,
        q7UncountedSku: report.q7UncountedSku,
      });
    }

    return NextResponse.json({ success: true, report });
  } catch (err) {
    return fail(err);
  }
}