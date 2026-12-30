import type { Q7Followup } from '@/lib/q7-followup';
import type { PanoramaRawData } from '@/lib/panorama-data';
import salesSnapshot from '@/data/panorama-sales-snapshot.json';
import {
  buildVarianceLines,
  summarizeBranchFromLines,
  topN,
  type BranchVarianceSummary,
  type VarianceLine,
} from '@/lib/panorama-variance';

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
};

const ACTION_CAUSE: Record<string, string> = {
  hoa_don_nhap: 'Dư hàng — cần hóa đơn nhập',
  hoa_don_xuat: 'Thiếu hàng — đối chiếu hóa đơn / đơn xuất sau kiểm',
  giam_ton: 'Thiếu hàng — đề xuất giảm tồn hệ thống',
  misa_vat_tu: 'Vật tư y tế — điều chỉnh trên MISA',
  kiem_tiep: 'Chưa kiểm xong — cần kiểm tiếp',
  khop: 'Khớp tồn sau đối chiếu',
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
      'Tiền chênh lệch và giá trị tồn kho dùng giá nhập (last_purchase_price). Mã không có giá nhập vẫn vào số lượng; cột tiền bỏ qua và ghi số mã/dòng thiếu giá.',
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
  };
}