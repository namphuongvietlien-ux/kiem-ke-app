import type { CatalogPrice } from '@/lib/q7-followup';
import { isMedicalSupply } from '@/lib/medical-supply';
import { purchaseUnitPrice } from '@/lib/purchase-price';
import { liveOf, type LiveStockMap, type Q7ReportLine } from '@/lib/q7-discrepancy';

export type VarianceLine = {
  storeShort: string;
  warehouseCode: string;
  sessionId: number;
  maHang: string;
  tenHang: string;
  dvt: string;
  counted: number;
  warehouseQty: number;
  chenh: number;
  purchasePrice: number | null;
  chenhAmount: number | null;
};

export type BranchVarianceSummary = {
  storeShort: string;
  warehouseCode: string;
  sessionId: number;
  countedSku: number;
  uncountedSku: number;
  warehouseStockQty: number;
  warehouseStockAmount: number;
  warehouseNoPriceSku: number;
  surplusQty: number;
  shortageQty: number;
  surplusAmount: number;
  shortageAmount: number;
  netQty: number;
  netAmount: number;
  noPriceSku: number;
  pctShortageAmountOfStock: number | null;
};

function countedAfterSale(row: Q7ReportLine, sold: Map<string, number>): number | null {
  if (!row.daKiem || row.slThucTe == null || !Number.isFinite(row.slThucTe)) return null;
  const sell = sold.get(row.maHang.trim()) || sold.get(row.maHang.trim().toUpperCase()) || 0;
  return Number(row.slThucTe) - sell;
}

export function buildVarianceLines(input: {
  storeShort: string;
  warehouseCode: string;
  sessionId: number;
  rows: Q7ReportLine[];
  live: LiveStockMap;
  surplusSold: Map<string, number>;
  catalog: Map<string, CatalogPrice>;
  industryByMa: Map<string, string>;
  includeMedical?: boolean;
}): VarianceLine[] {
  const out: VarianceLine[] = [];
  for (const row of input.rows) {
    if (row.ngoaiDanhMuc || !row.daKiem) continue;
    const ma = row.maHang.trim();
    const ind = input.industryByMa.get(ma) || input.industryByMa.get(ma.toUpperCase());
    if (!input.includeMedical && isMedicalSupply(ma, ind)) continue;
    const counted = countedAfterSale(row, input.surplusSold);
    if (counted == null) continue;
    const liveQty = liveOf(input.live, ma, row.dvt);
    const warehouseQty = liveQty != null ? liveQty : Number(row.slHeThong) || 0;
    const chenh = counted - warehouseQty;
    if (Math.abs(chenh) < 0.001) continue;
    const { unitPrice } = purchaseUnitPrice(input.catalog, ma);
    const chenhAmount = unitPrice != null ? Math.abs(chenh) * unitPrice : null;
    out.push({
      storeShort: input.storeShort,
      warehouseCode: input.warehouseCode,
      sessionId: input.sessionId,
      maHang: ma,
      tenHang: row.tenHang,
      dvt: row.dvt,
      counted,
      warehouseQty,
      chenh,
      purchasePrice: unitPrice,
      chenhAmount,
    });
  }
  return out;
}

export function summarizeBranchFromLines(
  storeShort: string,
  warehouseCode: string,
  sessionId: number,
  varianceLines: VarianceLine[],
  sessionRows: Q7ReportLine[],
  catalog: Map<string, CatalogPrice>,
  live: LiveStockMap
): BranchVarianceSummary {
  const countedSku = sessionRows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).length;
  const uncountedSku = sessionRows.filter((r) => !r.daKiem && !r.ngoaiDanhMuc).length;

  let surplusQty = 0;
  let shortageQty = 0;
  let surplusAmount = 0;
  let shortageAmount = 0;
  let noPriceSku = 0;

  for (const l of varianceLines) {
    if (l.chenh > 0) {
      surplusQty += l.chenh;
      if (l.chenhAmount != null) surplusAmount += l.chenhAmount;
      else noPriceSku += 1;
    } else if (l.chenh < 0) {
      shortageQty += Math.abs(l.chenh);
      if (l.chenhAmount != null) shortageAmount += l.chenhAmount;
      else noPriceSku += 1;
    }
  }

  const seen = new Set<string>();
  let warehouseStockQty = 0;
  let warehouseStockAmount = 0;
  let warehouseNoPriceSku = 0;
  for (const row of sessionRows) {
    if (row.ngoaiDanhMuc) continue;
    const ma = row.maHang.trim();
    const key = `${ma}\t${row.dvt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const liveQty = liveOf(live, ma, row.dvt);
    const qty = liveQty != null ? Math.max(0, liveQty) : Math.max(0, Number(row.slHeThong) || 0);
    if (qty <= 0) continue;
    warehouseStockQty += qty;
    const { unitPrice } = purchaseUnitPrice(catalog, ma);
    if (unitPrice != null) warehouseStockAmount += qty * unitPrice;
    else warehouseNoPriceSku += 1;
  }

  const netQty = surplusQty - shortageQty;
  const netAmount = surplusAmount - shortageAmount;
  const pctShortageAmountOfStock =
    warehouseStockAmount > 0 && shortageAmount > 0 ? (shortageAmount / warehouseStockAmount) * 100 : null;

  return {
    storeShort,
    warehouseCode,
    sessionId,
    countedSku,
    uncountedSku,
    warehouseStockQty,
    warehouseStockAmount,
    warehouseNoPriceSku,
    surplusQty,
    shortageQty,
    surplusAmount,
    shortageAmount,
    netQty,
    netAmount,
    noPriceSku,
    pctShortageAmountOfStock,
  };
}

export function topN<T>(items: T[], n: number, score: (t: T) => number): T[] {
  return [...items].sort((a, b) => score(b) - score(a)).slice(0, n);
}