import type { Q7Followup } from '@/lib/q7-followup';
import type { PanoramaRawData } from '@/lib/panorama-data';
import salesSnapshot from '@/data/panorama-sales-snapshot.json';
import q4CuSnapshot from '@/data/q4-cu-leftover-snapshot.json';
import { misaPurchaseMeta } from '@/lib/misa-purchase-prices';
import { STORE_LIST } from '@/lib/stores';
import {
  buildVarianceLines,
  summarizeBranchFromLines,
  topN,
  excludedLinesFromVariance,
  type BranchVarianceSummary,
  type ExcludedMoneyLine,
  type VarianceLine,
} from '@/lib/panorama-variance';
import { panoramaStockUnitPrice, pickMisaUnitRow } from '@/lib/misa-unit-pricing';

export type SalesBranchSnapshot = {
  storeShort: string;
  monthCount: number;
  monthFrom: string;
  monthTo: string;
  totalRevenue: number;
  avgMonthlyRevenue: number;
};

export type PanoramaCauseRow = {
  cause: string;
  count: number;
  kind: 'recorded' | 'inferred';
  note: string;
};

export type PanoramaReport = {
  generatedAt: string;
  reportDateLabel: string;
  priceNote: string;
  salesMeta: {
    amountBasis: string;
    periodHeader: string;
    note: string;
    sourceFiles: string[];
  };
  branchSummaries: (BranchVarianceSummary & {
    avgMonthlySales: number | null;
    salesMonthCount: number;
    salesRange: string | null;
    salesTotalRevenue: number | null;
    shortageVsAvgSalesMonths: number | null;
    salesNote: string | null;
  })[];
  varianceByStore: Record<string, { surplus: VarianceLine[]; shortage: VarianceLine[] }>;
  top50QtyOverall: VarianceLine[];
  top50AmountOverall: VarianceLine[];
  top50QtyByStore: Record<string, VarianceLine[]>;
  top50AmountByStore: Record<string, VarianceLine[]>;
  causes: PanoramaCauseRow[];
  q7ProgressPercent: number | null;
  q7CountedSku: number;
  q7UncountedSku: number;
  q7MatchSku: number | null;
  q7DiffSku: number | null;
  plan: PanoramaRawData['plan'];
  followup: Q7Followup;
  liveUpdatedAt: PanoramaRawData['liveUpdatedAt'];
  missingStores: string[];
  q4CuLeftover: typeof q4CuSnapshot;
  excludedMoneyLines: ExcludedMoneyLine[];
  excludedLineCount: number;
  excludedAmountTotal: number;
  unitPriceAudit?: { maHang: string; countDvt: string; misaDvt: string }[];
  priceSearchNote: string;
  storeSessions: {
    storeShort: string;
    sessionId: number;
    sessionStatus: string;
    stockTakenAt: string | null;
    countedSku: number;
    uncountedSku: number;
  }[];
};

const ACTION_CAUSE: Record<string, string> = {
  hoa_don_nhap: 'Dư hàng — cần hóa đơn nhập',
  hoa_don_xuat: 'Thiếu hàng — đối chiếu hóa đơn / đơn xuất sau kiểm',
  giam_ton: 'Thiếu hàng — đề xuất giảm tồn hệ thống',
  misa_vat_tu: 'Vật tư y tế — điều chỉnh trên MISA',
  kiem_tiep: 'Chưa kiểm xong — cần kiểm tiếp',
  khop: 'Khớp tồn sau đối chiếu (không liệt kê là nguyên nhân)',
  tang_so: 'Sau điều chuyển — tăng sổ Q7',
  giam_so: 'Sau điều chuyển — giảm sổ Q7',
  chua_kiem: 'Q7 chưa kiểm mã còn tồn',
};

function salesForStore(short: string): SalesBranchSnapshot | undefined {
  return (salesSnapshot.branches as SalesBranchSnapshot[]).find((b) => b.storeShort === short);
}

export function buildCauseRows(followup: Q7Followup): PanoramaCauseRow[] {
  const counts = new Map<string, { count: number; kind: PanoramaCauseRow['kind']; note: string }>();

  for (const row of followup.remaining.byAction) {
    if (row.action === 'khop') continue;
    const label = ACTION_CAUSE[row.action] || row.action;
    const prev = counts.get(label);
    const add = row.sku || 0;
    if (prev) prev.count += add;
    else
      counts.set(label, {
        count: add,
        kind: 'inferred',
        note: 'Đếm theo số mã trong phân loại việc còn lại tại Q7 (suy luận từ đối chiếu tồn, không phải lý do biên bản đã ký).',
      });
  }

  for (const row of followup.medical.byStore) {
    const label = 'Vật tư y tế lệch so với sổ đợt';
    const prev = counts.get(label);
    const add = row.sku || 0;
    if (prev) prev.count += add;
    else
      counts.set(label, {
        count: add,
        kind: 'inferred',
        note: 'Tổng hợp từ mã vật tư lệch theo từng kho.',
      });
  }

  if (followup.noStockIssues.length) {
    counts.set('Xuất khi tồn hiện tại bằng 0', {
      count: followup.noStockIssues.length,
      kind: 'inferred',
      note: 'Danh sách đơn xuất sau kiểm khi tồn vận hành không còn (phát sinh sau kiểm).',
    });
  }

  return [...counts.entries()]
    .map(([cause, v]) => ({ cause, count: v.count, kind: v.kind, note: v.note }))
    .sort((a, b) => b.count - a.count);
}

const STORE_ORDER = new Map(STORE_LIST.map((s, i) => [s.short, i]));

function sortBranches<T extends { storeShort: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const oa = STORE_ORDER.get(a.storeShort) ?? 999;
    const ob = STORE_ORDER.get(b.storeShort) ?? 999;
    return oa - ob;
  });
}

function appendQ4CuIfMissing(
  raw: PanoramaRawData,
  branchSummaries: PanoramaReport['branchSummaries']
) {
  const short = 'K9 Quận 4 Cũ';
  if (branchSummaries.some((b) => b.storeShort === short)) return;
  const live = raw.liveByWh.get(q4CuSnapshot.warehouseCode) || new Map();
  const seen = new Set<string>();
  const stockSkuSeen = new Set<string>();
  let warehouseStockQty = 0;
  let warehouseStockAmount = 0;
  let warehouseNoPriceSku = 0;
  let warehouseExcludedCostAboveSaleSku = 0;
  for (const [key, qty] of live) {
    const n = Number(qty) || 0;
    if (n === 0) continue;
    const [ma, unitPart] = key.split('|');
    const code = String(ma || '').trim();
    const dvt = unitPart ? String(unitPart).trim() : '';
    const dedupe = `${code}|${dvt}`;
    if (!code || seen.has(dedupe)) continue;
    seen.add(dedupe);
    warehouseStockQty += Math.abs(n);
    const price = panoramaStockUnitPrice(raw.catalog, code, dvt || undefined);
    const skuKey = code.toUpperCase();
    if (price.excludedCostAboveSale) {
      if (!stockSkuSeen.has(skuKey)) {
        stockSkuSeen.add(skuKey);
        warehouseExcludedCostAboveSaleSku += 1;
      }
      continue;
    }
    if (price.hasPriceForMoney && price.unitPrice != null) warehouseStockAmount += Math.abs(n) * price.unitPrice;
    else {
      if (!stockSkuSeen.has(skuKey)) {
        stockSkuSeen.add(skuKey);
        warehouseNoPriceSku += 1;
      }
    }
  }
  const sales = salesForStore(short);
  branchSummaries.push({
    storeShort: short,
    warehouseCode: q4CuSnapshot.warehouseCode,
    sessionId: 0,
    countedSku: 0,
    uncountedSku: 0,
    warehouseStockQty,
    warehouseStockAmount,
    warehouseNoPriceSku,
    warehouseExcludedCostAboveSaleSku,
    surplusQty: 0,
    shortageQty: 0,
    surplusAmount: 0,
    shortageAmount: 0,
    netQty: 0,
    netAmount: 0,
    noPriceSku: 0,
    excludedFromMoneyLines: 0,
    excludedFromMoneyAmount: 0,
    pctShortageAmountOfStock: null,
    pctSurplusAmountOfStock: null,
    avgMonthlySales: sales?.avgMonthlyRevenue ?? null,
    salesMonthCount: sales?.monthCount ?? 0,
    salesRange: sales ? `${sales.monthFrom} → ${sales.monthTo}` : null,
    salesTotalRevenue: sales?.totalRevenue ?? null,
    shortageVsAvgSalesMonths: null,
    salesNote:
      'Chưa có đợt kiểm kê trên app — bảng chênh thiếu/dư theo số đếm để trống. Vẫn ghi doanh thu từ sổ bán và tồn sót sổ 178 Hoàng Diệu (mục 8).',
  });
}

export function buildPanoramaReport(raw: PanoramaRawData, progress?: { percent: number; matchCount: number; diffCount: number } | null): PanoramaReport {
  const varianceByStore: PanoramaReport['varianceByStore'] = {};
  const allVariance: VarianceLine[] = [];
  const branchSummaries: PanoramaReport['branchSummaries'] = [];

  for (const bundle of raw.storeBundles) {
    const lines = buildVarianceLines({
      storeShort: bundle.storeShort,
      warehouseCode: bundle.warehouseCode,
      sessionId: bundle.sessionId,
      rows: bundle.rows,
      live: bundle.live,
      surplusSold: bundle.surplusSold,
      catalog: raw.catalog,
      industryByMa: raw.industryByMa,
    });
    const surplus = lines.filter((l) => l.chenh > 0);
    const shortage = lines.filter((l) => l.chenh < 0);
    varianceByStore[bundle.storeShort] = { surplus, shortage };
    allVariance.push(...lines);

    const summary = summarizeBranchFromLines(
      bundle.storeShort,
      bundle.warehouseCode,
      bundle.sessionId,
      lines,
      bundle.rows,
      raw.catalog,
      bundle.live
    );

    const sales = salesForStore(bundle.storeShort);
    let salesNote: string | null = null;
    let avgMonthlySales: number | null = null;
    let shortageVsAvgSalesMonths: number | null = null;
    if (sales) {
      avgMonthlySales = sales.avgMonthlyRevenue;
      if (summary.shortageAmount > 0 && avgMonthlySales > 0) {
        shortageVsAvgSalesMonths = summary.shortageAmount / avgMonthlySales;
      }
    } else {
      salesNote = 'Không có dòng bán trong ba file sổ chi tiết bán hàng đã nộp — không tính doanh thu trung bình.';
    }

    branchSummaries.push({
      ...summary,
      avgMonthlySales,
      salesMonthCount: sales?.monthCount ?? 0,
      salesRange: sales ? `${sales.monthFrom} → ${sales.monthTo}` : null,
      salesTotalRevenue: sales?.totalRevenue ?? null,
      shortageVsAvgSalesMonths,
      salesNote,
    });
  }

  appendQ4CuIfMissing(raw, branchSummaries);
  sortBranches(branchSummaries);

  const excludedMoneyLines = excludedLinesFromVariance(allVariance);
  const excludedAmountTotal = excludedMoneyLines.reduce((s, e) => s + e.excludedAmount, 0);

  const misa = misaPurchaseMeta();
  const priceSearchNote =
    `Đã tra: cột last_purchase_price, cost_price, average_cost trên public.products (hiện chưa có giá > 0 trên toàn danh mục); ` +
    `file nhập khẩu MISA «Giá vốn» theo (mã, ĐVT) (${misa.skuCount} mã tổng hợp). Dòng có Giá vốn > Giá bán cùng ĐVT: bỏ khỏi tổng tiền, không thay bằng Giá bán (${excludedMoneyLines.length} dòng). Sổ bán chỉ phục vụ doanh thu trung bình.`;

  const unitPriceAudit: PanoramaReport['unitPriceAudit'] = [];
  for (const bundle of raw.storeBundles) {
    for (const row of bundle.rows) {
      if (row.maHang.trim().toUpperCase() !== 'HCNXXX1001' || !row.daKiem) continue;
      const misaRow = pickMisaUnitRow(row.maHang, row.dvt);
      unitPriceAudit.push({
        maHang: 'HCNXXX1001',
        countDvt: row.dvt,
        misaDvt: misaRow?.dvt ?? '(không có dòng MISA)',
      });
      break;
    }
  }

  const storeSessions = raw.storeBundles.map((b) => {
    const countedSku = b.rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).length;
    const uncountedSku = b.rows.filter((r) => !r.daKiem && !r.ngoaiDanhMuc).length;
    return {
      storeShort: b.storeShort,
      sessionId: b.sessionId,
      sessionStatus: b.sessionStatus,
      stockTakenAt: b.stockTakenAt,
      countedSku,
      uncountedSku,
    };
  });

  if (!storeSessions.some((s) => s.storeShort === 'K9 Quận 4 Cũ')) {
    storeSessions.push({
      storeShort: 'K9 Quận 4 Cũ',
      sessionId: 0,
      sessionStatus: 'Chưa có đợt kiểm kê',
      stockTakenAt: null,
      countedSku: 0,
      uncountedSku: 0,
    });
  }
  sortBranches(storeSessions);

  const top50QtyOverall = topN(allVariance, 50, (l) => Math.abs(l.chenh));
  const top50AmountOverall = topN(
    allVariance.filter((l) => l.chenhAmount != null),
    50,
    (l) => l.chenhAmount || 0
  );

  const top50QtyByStore: Record<string, VarianceLine[]> = {};
  const top50AmountByStore: Record<string, VarianceLine[]> = {};
  for (const [store, bucket] of Object.entries(varianceByStore)) {
    const combined = [...bucket.surplus, ...bucket.shortage];
    top50QtyByStore[store] = topN(combined, 50, (l) => Math.abs(l.chenh));
    top50AmountByStore[store] = topN(
      combined.filter((l) => l.chenhAmount != null),
      50,
      (l) => l.chenhAmount || 0
    );
  }

  const q7Rows = raw.storeBundles.find((b) => b.warehouseCode === 'Q7')?.rows || [];
  const q7CountedSku = q7Rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).length;
  const q7UncountedSku = q7Rows.filter((r) => !r.daKiem && !r.ngoaiDanhMuc).length;

  const dt = new Date(raw.generatedAt);
  const reportDateLabel = dt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });

  return {
    generatedAt: raw.generatedAt,
    reportDateLabel,
    priceNote:
      'Tiền chênh lệch và tồn PM: «Giá vốn» MISA đúng ĐVT đếm (hoặc giá nhập/cost trên phần mềm khi không có dòng MISA). Cột tiền ghi «Giá vốn» — không dùng giá bán. Khi Giá vốn > Giá bán cùng ĐVT: giữ SL thiếu/dư, bỏ tiền khỏi tổng và liệt kê ở mục dòng loại trừ. Mã thiếu nguồn giá vốn: vẫn có SL, không có tiền.',
    salesMeta: {
      amountBasis: salesSnapshot.amountBasis,
      periodHeader: salesSnapshot.periodHeader,
      note: salesSnapshot.note,
      sourceFiles: salesSnapshot.sourceFiles,
    },
    branchSummaries,
    varianceByStore,
    top50QtyOverall,
    top50AmountOverall,
    top50QtyByStore,
    top50AmountByStore,
    causes: buildCauseRows(raw.followup),
    q7ProgressPercent: progress?.percent ?? null,
    q7CountedSku,
    q7UncountedSku,
    q7MatchSku: progress?.matchCount ?? null,
    q7DiffSku: progress?.diffCount ?? null,
    plan: raw.plan,
    followup: raw.followup,
    liveUpdatedAt: raw.liveUpdatedAt,
    missingStores: raw.missingStores,
    q4CuLeftover: q4CuSnapshot,
    excludedMoneyLines,
    excludedLineCount: excludedMoneyLines.length,
    excludedAmountTotal,
    unitPriceAudit,
    priceSearchNote,
    storeSessions,
  };
}