import type { EnrichedReportRow } from '@/lib/report-enrich';
import { UNGROUPED } from '@/lib/report-enrich';

export type GroupAgg = {
  nhom: string;
  skus: number;
  counted: number;
  match: number;
  surplus: number;
  shortage: number;
  uncounted: number;
  outside: number;
  surplusQty: number;
  shortageQty: number;
  surplusValue: number | null;
  shortageValue: number | null;
  netQty: number;
  netValue: number | null;
};

export type AnalysisSnapshot = {
  rows: EnrichedReportRow[];
  excludedNhoms: string[];
  groups: GroupAgg[];
  statusBars: { name: string; count: number; qty: number; value: number | null }[];
  /** Top N cho biểu đồ (không dùng làm bảng chi tiết). */
  topDiffQty: EnrichedReportRow[];
  topDiffValue: EnrichedReportRow[];
  /** Toàn bộ mã lệch đã kiểm (trong phạm vi lọc), kèm SL + giá trị tiền. */
  allDiffRows: EnrichedReportRow[];
  kpis: {
    totalSkus: number;
    counted: number;
    uncounted: number;
    match: number;
    surplus: number;
    shortage: number;
    outside: number;
    recount: number;
    pctChecked: number;
    surplusQty: number;
    shortageQty: number;
    netQty: number;
    surplusValue: number | null;
    shortageValue: number | null;
    netValue: number | null;
    hasAnyPrice: boolean;
  };
};

const abs = (n: number | null | undefined) => Math.abs(n || 0);

function emptyGroup(nhom: string): GroupAgg {
  return {
    nhom,
    skus: 0,
    counted: 0,
    match: 0,
    surplus: 0,
    shortage: 0,
    uncounted: 0,
    outside: 0,
    surplusQty: 0,
    shortageQty: 0,
    surplusValue: 0,
    shortageValue: 0,
    netQty: 0,
    netValue: 0,
  };
}

export function listNhoms(rows: EnrichedReportRow[]): string[] {
  const set = new Set<string>();
  for (const r of rows) set.add(r.nhom || UNGROUPED);
  return [...set].sort((a, b) => a.localeCompare(b, 'vi'));
}

export function buildAnalysis(
  allRows: EnrichedReportRow[],
  excludedNhoms: string[] = []
): AnalysisSnapshot {
  const excluded = new Set(excludedNhoms);
  const rows = allRows.filter((r) => !excluded.has(r.nhom || UNGROUPED));

  const byNhom = new Map<string, GroupAgg>();
  const bump = (nhom: string) => {
    const key = nhom || UNGROUPED;
    let g = byNhom.get(key);
    if (!g) {
      g = emptyGroup(key);
      byNhom.set(key, g);
    }
    return g;
  };

  let counted = 0,
    uncounted = 0,
    match = 0,
    surplus = 0,
    shortage = 0,
    outside = 0,
    recount = 0,
    surplusQty = 0,
    shortageQty = 0,
    surplusValue = 0,
    shortageValue = 0;
  let hasAnyPrice = false;
  let priceOnSurplus = true;
  let priceOnShortage = true;

  for (const r of rows) {
    if (r.giaVon != null) hasAnyPrice = true;
    const g = bump(r.nhom);
    g.skus++;

    if (r.ngoaiDanhMuc) {
      outside++;
      g.outside++;
      continue;
    }
    if (!r.daKiem) {
      if (r.slHeThong > 0.001) {
        uncounted++;
        g.uncounted++;
      }
      continue;
    }
    counted++;
    g.counted++;
    if (r.trangThai === 'Khớp') {
      match++;
      g.match++;
    } else if (r.trangThai === 'Dư hàng') {
      surplus++;
      g.surplus++;
      const q = abs(r.chenhLech);
      surplusQty += q;
      g.surplusQty += q;
      g.netQty += r.chenhLech || 0;
      if (r.giaTriLech != null) {
        surplusValue += r.giaTriLech;
        g.surplusValue = (g.surplusValue || 0) + r.giaTriLech;
        g.netValue = (g.netValue || 0) + (r.chenhLech || 0) * (r.giaVon || 0);
      } else priceOnSurplus = false;
    } else if (r.trangThai === 'Thiếu hàng') {
      shortage++;
      g.shortage++;
      const q = abs(r.chenhLech);
      shortageQty += q;
      g.shortageQty += q;
      g.netQty += r.chenhLech || 0;
      if (r.giaTriLech != null) {
        shortageValue += r.giaTriLech;
        g.shortageValue = (g.shortageValue || 0) + r.giaTriLech;
        g.netValue = (g.netValue || 0) + (r.chenhLech || 0) * (r.giaVon || 0);
      } else priceOnShortage = false;
    }
    if (r.canDemLai) recount++;
  }

  const groups = [...byNhom.values()]
    .map((g) => ({
      ...g,
      surplusValue: g.surplusValue === 0 && !hasAnyPrice ? null : g.surplusValue,
      shortageValue: g.shortageValue === 0 && !hasAnyPrice ? null : g.shortageValue,
      netValue: g.netValue === 0 && !hasAnyPrice ? null : g.netValue,
    }))
    .sort((a, b) => b.surplusQty + b.shortageQty - (a.surplusQty + a.shortageQty));

  const denom = counted + uncounted;
  const statusBars = [
    { name: 'Khớp', count: match, qty: 0, value: null as number | null },
    { name: 'Dư hàng', count: surplus, qty: surplusQty, value: priceOnSurplus && hasAnyPrice ? surplusValue : null },
    { name: 'Thiếu hàng', count: shortage, qty: shortageQty, value: priceOnShortage && hasAnyPrice ? shortageValue : null },
    { name: 'Chưa kiểm', count: uncounted, qty: 0, value: null },
    { name: 'Ngoài DM', count: outside, qty: 0, value: null },
  ];

  const diffs = rows.filter(
    (r) => r.daKiem && !r.ngoaiDanhMuc && r.trangThai !== 'Khớp' && r.chenhLech != null
  );
  const allDiffRows = [...diffs].sort((a, b) => {
    const bv = abs(b.giaTriLech) || abs(b.chenhLech);
    const av = abs(a.giaTriLech) || abs(a.chenhLech);
    if (bv !== av) return bv - av;
    return abs(b.chenhLech) - abs(a.chenhLech);
  });
  const topDiffQty = allDiffRows.slice(0, 25);
  const topDiffValue = [...diffs]
    .filter((r) => r.giaTriLech != null)
    .sort((a, b) => abs(b.giaTriLech) - abs(a.giaTriLech))
    .slice(0, 25);

  return {
    rows,
    excludedNhoms,
    groups,
    statusBars,
    topDiffQty,
    topDiffValue,
    allDiffRows,
    kpis: {
      totalSkus: rows.length,
      counted,
      uncounted,
      match,
      surplus,
      shortage,
      outside,
      recount,
      pctChecked: denom > 0 ? Math.round((counted / denom) * 1000) / 10 : 0,
      surplusQty,
      shortageQty,
      netQty: surplusQty - shortageQty,
      surplusValue: priceOnSurplus && hasAnyPrice ? surplusValue : null,
      shortageValue: priceOnShortage && hasAnyPrice ? shortageValue : null,
      netValue:
        priceOnSurplus && priceOnShortage && hasAnyPrice ? surplusValue - shortageValue : null,
      hasAnyPrice,
    },
  };
}

export function money(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return `${Math.round(n).toLocaleString('vi-VN')}đ`;
}

export function qty(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
