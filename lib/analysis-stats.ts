import type { EnrichedReportRow } from '@/lib/report-enrich';
import { UNGROUPED } from '@/lib/report-enrich';
import { buildKhopKhoTotals, buildStatusValueRows, type KhopKhoTotals, type StatusValueRow } from '@/lib/khop-kho';
import {
  absQty,
  effectiveDiff,
  effectiveStatus,
  isUncountedInCatalog,
  withUncountedAsShortage,
} from '@/lib/uncounted-shortage';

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
  statusValueRows: StatusValueRow[];
  khopKho: KhopKhoTotals;
  /** Top N cho biểu đồ (không dùng làm bảng chi tiết). */
  topDiffQty: EnrichedReportRow[];
  topDiffValue: EnrichedReportRow[];
  /** Toàn bộ mã lệch (đã kiểm + chưa kiểm tính thiếu), kèm SL + giá trị tiền. */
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
    matchValue: number | null;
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

function withVarianceMoney(r: EnrichedReportRow): EnrichedReportRow {
  const overlaid = withUncountedAsShortage(r);
  const diff = overlaid.chenhLech;
  const giaTriLech =
    overlaid.giaVon != null && diff != null ? Math.abs(diff) * overlaid.giaVon : overlaid.giaTriLech;
  return { ...overlaid, giaTriLech };
}

export function buildAnalysis(
  allRows: EnrichedReportRow[],
  excludedNhoms: string[] = []
): AnalysisSnapshot {
  const excluded = new Set(excludedNhoms);
  const source = allRows.filter((r) => !excluded.has(r.nhom || UNGROUPED));
  const rows = source.map(withVarianceMoney);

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

  for (const r of source) {
    if (r.giaVon != null) hasAnyPrice = true;
    const g = bump(r.nhom);
    g.skus++;

    if (r.ngoaiDanhMuc) {
      outside++;
      g.outside++;
      continue;
    }
    if (isUncountedInCatalog(r)) {
      if (r.slHeThong > 0.001) {
        uncounted++;
        g.uncounted++;
      }
    } else {
      counted++;
      g.counted++;
    }

    const status = effectiveStatus(r);
    const diff = effectiveDiff(r);
    if (status === 'Khớp') {
      match++;
      g.match++;
    } else if (status === 'Dư hàng') {
      surplus++;
      g.surplus++;
      const q = abs(diff);
      surplusQty += q;
      g.surplusQty += q;
      g.netQty += diff || 0;
      if (r.giaVon != null && diff != null) {
        const v = Math.abs(diff) * r.giaVon;
        surplusValue += v;
        g.surplusValue = (g.surplusValue || 0) + v;
        g.netValue = (g.netValue || 0) + (diff || 0) * (r.giaVon || 0);
      } else priceOnSurplus = false;
    } else if (status === 'Thiếu hàng') {
      shortage++;
      g.shortage++;
      const q = abs(diff);
      shortageQty += q;
      g.shortageQty += q;
      g.netQty += diff || 0;
      if (r.giaVon != null && diff != null) {
        const v = Math.abs(diff) * r.giaVon;
        shortageValue += v;
        g.shortageValue = (g.shortageValue || 0) + v;
        g.netValue = (g.netValue || 0) + (diff || 0) * (r.giaVon || 0);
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
  const khopKho = buildKhopKhoTotals(
    source.map((r) => ({
      slHeThong: r.slHeThong,
      slThucTe: r.slThucTe,
      daKiem: r.daKiem,
      ngoaiDanhMuc: r.ngoaiDanhMuc,
      trangThai: r.trangThai,
      giaVon: r.giaVon,
    }))
  );
  const statusValueRows = buildStatusValueRows(
    source.map((r) => ({
      slHeThong: r.slHeThong,
      slThucTe: r.slThucTe,
      daKiem: r.daKiem,
      ngoaiDanhMuc: r.ngoaiDanhMuc,
      trangThai: r.trangThai,
      giaVon: r.giaVon,
    }))
  );

  const statusBars = [
    { name: 'Khớp', count: match, qty: 0, value: khopKho.match.value },
    { name: 'Dư hàng', count: surplus, qty: surplusQty, value: priceOnSurplus && hasAnyPrice ? surplusValue : null },
    { name: 'Thiếu hàng', count: shortage, qty: shortageQty, value: priceOnShortage && hasAnyPrice ? shortageValue : null },
    { name: 'Ngoài DM', count: outside, qty: 0, value: null },
  ];

  const diffs = rows.filter((r) => {
    if (r.ngoaiDanhMuc) return false;
    const status = r.trangThai;
    return status !== 'Khớp' && r.chenhLech != null && absQty(r.chenhLech) >= 0.0005;
  });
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
    statusValueRows,
    khopKho,
    topDiffQty,
    topDiffValue,
    allDiffRows,
    kpis: {
      totalSkus: source.length,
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
      matchValue: khopKho.match.value,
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
