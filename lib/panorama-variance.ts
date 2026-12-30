import type { CatalogPrice } from '@/lib/q7-followup';
import { isMedicalSupply } from '@/lib/medical-supply';
import { panoramaStockUnitPrice, panoramaUnitPrice } from '@/lib/misa-unit-pricing';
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
  /** Giá vốn / giá nhập dùng cho cột tiền (null khi bỏ khỏi tổng vì Giá vốn > Giá bán). */
  giaVon: number | null;
  giaBan: number | null;
  misaDvtMatched: string | null;
  excludedCostAboveSale: boolean;
  chenhAmount: number | null;
};

export type ExcludedMoneyLine = {
  storeShort: string;
  maHang: string;
  tenHang: string;
  dvt: string;
  misaDvtMatched: string | null;
  direction: 'shortage' | 'surplus';
  qty: number;
  giaVon: number;
  giaBan: number;
  excludedAmount: number;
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
  warehouseExcludedCostAboveSaleSku: number;
  surplusQty: number;
  shortageQty: number;
  surplusAmount: number;
  shortageAmount: number;
  netQty: number;
  netAmount: number;
  noPriceSku: number;
  excludedFromMoneyLines: number;
  excludedFromMoneyAmount: number;
  pctShortageAmountOfStock: number | null;
  pctSurplusAmountOfStock: number | null;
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
    const price = panoramaUnitPrice(input.catalog, ma, row.dvt);
    const qtyAbs = Math.abs(chenh);
    const chenhAmount =
      price.hasPriceForMoney && price.unitPrice != null ? qtyAbs * price.unitPrice : null;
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
      giaVon: price.giaVon,
      giaBan: price.giaBan,
      misaDvtMatched: price.misaDvtMatched,
      excludedCostAboveSale: price.excludedCostAboveSale,
      chenhAmount,
    });
  }
  return out;
}

export function excludedLinesFromVariance(lines: VarianceLine[]): ExcludedMoneyLine[] {
  const out: ExcludedMoneyLine[] = [];
  for (const l of lines) {
    if (!l.excludedCostAboveSale || l.giaVon == null || l.giaBan == null) continue;
    const qty = Math.abs(l.chenh);
    out.push({
      storeShort: l.storeShort,
      maHang: l.maHang,
      tenHang: l.tenHang,
      dvt: l.dvt,
      misaDvtMatched: l.misaDvtMatched,
      direction: l.chenh > 0 ? 'surplus' : 'shortage',
      qty,
      giaVon: l.giaVon,
      giaBan: l.giaBan,
      excludedAmount: qty * l.giaVon,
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
  let excludedFromMoneyLines = 0;
  let excludedFromMoneyAmount = 0;

  for (const l of varianceLines) {
    if (l.excludedCostAboveSale && l.giaVon != null) {
      excludedFromMoneyLines += 1;
      excludedFromMoneyAmount += Math.abs(l.chenh) * l.giaVon;
    }
    if (l.chenh > 0) {
      surplusQty += l.chenh;
      if (l.chenhAmount != null) surplusAmount += l.chenhAmount;
      else if (!l.excludedCostAboveSale) noPriceSku += 1;
    } else if (l.chenh < 0) {
      shortageQty += Math.abs(l.chenh);
      if (l.chenhAmount != null) shortageAmount += l.chenhAmount;
      else if (!l.excludedCostAboveSale) noPriceSku += 1;
    }
  }

  const seen = new Set<string>();
  let warehouseStockQty = 0;
  let warehouseStockAmount = 0;
  let warehouseNoPriceSku = 0;
  let warehouseExcludedCostAboveSaleSku = 0;
  const stockSkuSeen = new Set<string>();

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
    const price = panoramaStockUnitPrice(catalog, ma, row.dvt);
    const skuKey = ma.toUpperCase();
    if (price.excludedCostAboveSale) {
      if (!stockSkuSeen.has(skuKey)) {
        stockSkuSeen.add(skuKey);
        warehouseExcludedCostAboveSaleSku += 1;
      }
      continue;
    }
    if (price.hasPriceForMoney && price.unitPrice != null) warehouseStockAmount += qty * price.unitPrice;
    else {
      if (!stockSkuSeen.has(skuKey)) {
        stockSkuSeen.add(skuKey);
        warehouseNoPriceSku += 1;
      }
    }
  }

  const netQty = surplusQty - shortageQty;
  const netAmount = surplusAmount - shortageAmount;
  const pctShortageAmountOfStock =
    warehouseStockAmount > 0 && shortageAmount > 0 ? (shortageAmount / warehouseStockAmount) * 100 : null;
  const pctSurplusAmountOfStock =
    warehouseStockAmount > 0 && surplusAmount > 0 ? (surplusAmount / warehouseStockAmount) * 100 : null;

  return {
    storeShort,
    warehouseCode,
    sessionId,
    countedSku,
    uncountedSku,
    warehouseStockQty,
    warehouseStockAmount,
    warehouseNoPriceSku,
    warehouseExcludedCostAboveSaleSku,
    surplusQty,
    shortageQty,
    surplusAmount,
    shortageAmount,
    netQty,
    netAmount,
    noPriceSku,
    excludedFromMoneyLines,
    excludedFromMoneyAmount,
    pctShortageAmountOfStock,
    pctSurplusAmountOfStock,
  };
}

export function topN<T>(items: T[], n: number, score: (t: T) => number): T[] {
  return [...items].sort((a, b) => score(b) - score(a)).slice(0, n);
}