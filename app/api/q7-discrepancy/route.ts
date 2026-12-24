import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess } from '@/lib/admin-auth';
import { resolveReportSession } from '@/lib/session';
import { STORE_LIST } from '@/lib/stores';
import { type SurplusSaleWorkspacePayload } from '@/lib/surplus-sale';
import {
  BRANCH_WAREHOUSE,
  Q7_COUNT_STORE,
  buildQ7DiscrepancyPlan,
  type Q7ReportLine,
} from '@/lib/q7-discrepancy';
import { buildQ7Followup } from '@/lib/q7-followup';
import {
  loadBookQty,
  loadCatalogPrices,
  loadLastCountAt,
  loadLiveStock,
  loadOutsideCounts,
  loadPostedMoves,
  loadStoppedStock,
} from '@/lib/q7-followup-load';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type ReportRpc = {
  ma_hang: string;
  ten_hang: string;
  dvt: string;
  sl_he_thong: number | string;
  sl_thuc_te: number | string | null;
  da_kiem: boolean;
  ngoai_danh_muc: boolean;
};

async function loadReport(sessionId: number): Promise<Q7ReportLine[]> {
  const PAGE = 1000;
  const rows: Q7ReportLine[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db().rpc('report', { p_session_id: sessionId }).range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as ReportRpc[];
    for (const r of page) {
      rows.push({
        maHang: r.ma_hang,
        tenHang: r.ten_hang,
        dvt: r.dvt,
        slHeThong: Number(r.sl_he_thong) || 0,
        slThucTe: r.sl_thuc_te == null || r.sl_thuc_te === '' ? null : Number(r.sl_thuc_te),
        daKiem: Boolean(r.da_kiem),
        ngoaiDanhMuc: Boolean(r.ngoai_danh_muc),
      });
    }
    if (page.length < PAGE) break;
  }
  return rows;
}

async function loadSurplus(sessionId: number): Promise<Map<string, number>> {
  const { data, error } = await db()
    .from('surplus_sale_workspace')
    .select('payload')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) throw error;
  const payload = (data?.payload || null) as SurplusSaleWorkspacePayload | null;
  const map = new Map<string, number>();
  for (const line of payload?.lines || []) {
    if (line.selected === false) continue;
    const q = Number(line.qtyBan);
    if (!line.maHang || !Number.isFinite(q) || q <= 0) continue;
    map.set(line.maHang.trim(), q);
  }
  return map;
}

/** Tổng hợp chênh lệch chi nhánh ↔ Q7. Chỉ đọc. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const q7Session = await resolveReportSession(Q7_COUNT_STORE.name, null);
    if (!q7Session) {
      return NextResponse.json({ success: false, error: 'Kho Q7 chưa có đợt kiểm kê' }, { status: 404 });
    }

    const { catalog, priceByMa, industryByMa, slugByProductId } = await loadCatalogPrices();
    const { liveByWh, liveUpdatedAt } = await loadLiveStock(slugByProductId);
    const q7Rows = await loadReport(q7Session.id);

    const branches = [];
    const missing: string[] = [];
    const sessionMeta: { sessionId: number; storeShort: string; warehouseCode: string; stockTakenAt: string | null }[] = [
      {
        sessionId: q7Session.id,
        storeShort: Q7_COUNT_STORE.short,
        warehouseCode: 'Q7',
        stockTakenAt: q7Session.stock_taken_at,
      },
    ];
    for (const store of STORE_LIST) {
      if (store.code === Q7_COUNT_STORE.code || store.code === 'KHOTCTX0001') continue;
      const wh = BRANCH_WAREHOUSE[store.name];
      if (!wh) continue;
      const session = await resolveReportSession(store.name, null);
      if (!session) {
        missing.push(store.short);
        continue;
      }
      const rows = await loadReport(session.id);
      const surplusSold = await loadSurplus(session.id);
      branches.push({
        store,
        warehouseCode: wh,
        sessionId: session.id,
        sessionStatus: session.status,
        stockTakenAt: session.stock_taken_at,
        rows,
        live: liveByWh.get(wh) || new Map(),
        surplusSold,
      });
      sessionMeta.push({
        sessionId: session.id,
        storeShort: store.short,
        warehouseCode: wh,
        stockTakenAt: session.stock_taken_at,
      });
    }

    const plan = buildQ7DiscrepancyPlan(
      branches,
      {
        sessionId: q7Session.id,
        sessionStatus: q7Session.status,
        rows: q7Rows,
        live: liveByWh.get('Q7') || new Map(),
      },
      priceByMa,
      industryByMa
    );

    const sessionIds = sessionMeta.map((s) => s.sessionId);
    const since = sessionMeta
      .map((s) => s.stockTakenAt)
      .filter((v): v is string => Boolean(v))
      .sort()[0] || '2026-12-03';
    const [outside, lastCountAt, bookByStoreMa, moves] = await Promise.all([
      loadOutsideCounts(sessionMeta),
      loadLastCountAt(sessionIds),
      loadBookQty(sessionIds),
      loadPostedMoves(since < '2026-12-03' ? since : '2026-12-03'),
    ]);
    const names = new Map<string, string>();
    for (const row of q7Rows) names.set(row.maHang.trim().toUpperCase(), row.tenHang);
    const stoppedStock = await loadStoppedStock(liveByWh, names);

    const followup = buildQ7Followup({
      stores: branches.map((b) => ({
        storeShort: b.store.short,
        warehouseCode: b.warehouseCode,
        sessionId: b.sessionId,
        stockTakenAt: b.stockTakenAt,
        rows: b.rows,
        live: b.live,
        surplusSold: b.surplusSold,
      })),
      q7: {
        storeShort: Q7_COUNT_STORE.short,
        warehouseCode: 'Q7',
        sessionId: q7Session.id,
        stockTakenAt: q7Session.stock_taken_at,
        rows: q7Rows,
        live: liveByWh.get('Q7') || new Map(),
      },
      catalog,
      outside,
      moves,
      lastCountAt,
      stoppedStock,
      bookByStoreMa,
      liveByWh,
    });

    const q7Counted = q7Rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).length;
    const q7Uncounted = q7Rows.filter((r) => !r.daKiem && !r.ngoaiDanhMuc).length;

    return NextResponse.json({
      success: true,
      generatedAt: new Date().toISOString(),
      rule: plan.rule,
      q7: {
        store: Q7_COUNT_STORE.name,
        short: Q7_COUNT_STORE.short,
        sessionId: q7Session.id,
        status: q7Session.status,
        stockTakenAt: q7Session.stock_taken_at,
        countedIn: q7Counted,
        uncountedIn: q7Uncounted,
        liveUpdatedAt: liveUpdatedAt.Q7 || null,
      },
      missingStores: missing,
      liveUpdatedAt,
      branches: plan.branches,
      totals: plan.totals,
      lines: plan.lines,
      followup,
    });
  } catch (err) {
    return fail(err);
  }
}
