import { foldSales, type SalesReject, type SalesSkuUnitQty } from '@/lib/sales-ledger';

export type StockBookRow = {
  maHang: string;
  ten: string;
  dvt: string;
  qty: number;
  openQty: number | null;
  salesAppliedQty: number;
};

export type AltUnit = { maHang: string; dvt: string; tyLe: number | null };

export type SalesPreviewLine = {
  maHang: string;
  tenHang: string;
  dvt: string;
  qtyBefore: number;
  qtySold: number;
  qtyAfter: number;
  openQty: number;
  salesAppliedBefore: number;
  deltaSold: number;
  daKiem: boolean;
  warning: string;
};

export type SalesPreviewResult = {
  apply: SalesPreviewLine[];
  rejected: SalesReject[];
  unchanged: number;
  soldSku: number;
  warningNegative: number;
  desiredSold: Record<string, number>;
};

const EPS = 0.0000001;

export function openingQty(row: Pick<StockBookRow, 'qty' | 'openQty'>): number {
  return row.openQty == null ? row.qty : row.openQty;
}

/** Đổi SL bán về đơn vị cơ sở của tồn đợt. */
export function convertSalesQtyToStockUnit(
  saleDvt: string,
  saleQty: number,
  stockDvt: string,
  alts: AltUnit[]
): { ok: true; qty: number } | { ok: false; reason: string } {
  const sale = foldSales(saleDvt);
  const stock = foldSales(stockDvt);
  if (!sale || !stock || sale === stock) return { ok: true, qty: saleQty };
  const hit = alts.find((a) => foldSales(a.dvt) === sale && a.tyLe != null && a.tyLe > 0);
  if (hit && hit.tyLe) return { ok: true, qty: saleQty * hit.tyLe };
  return {
    ok: false,
    reason: `ĐVT bán «${saleDvt || '-'}» khác ĐVT tồn «${stockDvt || '-'}» và không có tỷ lệ quy đổi`,
  };
}

export function buildSalesPreview(opts: {
  units: SalesSkuUnitQty[];
  stock: StockBookRow[];
  alts: AltUnit[];
  countedSkus: Set<string>;
}): SalesPreviewResult {
  const stockByMa = new Map(opts.stock.map((s) => [s.maHang, s]));
  const altsByMa = new Map<string, AltUnit[]>();
  for (const a of opts.alts) {
    const list = altsByMa.get(a.maHang);
    if (list) list.push(a);
    else altsByMa.set(a.maHang, [a]);
  }

  const sold = new Map<string, { qty: number; tenHang: string; failed: string | null }>();
  const rejected: SalesReject[] = [];

  for (const unit of opts.units) {
    const stock = stockByMa.get(unit.maHang);
    if (!stock) {
      rejected.push({
        row: 0,
        maHang: unit.maHang,
        orderCode: '',
        reason: `Mã ${unit.maHang} không có trong tồn đợt (dịch vụ hoặc chưa có ảnh chụp) — không trừ tồn`,
      });
      continue;
    }
    const conv = convertSalesQtyToStockUnit(unit.dvt, unit.qty, stock.dvt, altsByMa.get(unit.maHang) || []);
    const prev = sold.get(unit.maHang) || { qty: 0, tenHang: unit.tenHang || stock.ten, failed: null };
    if (!conv.ok) {
      prev.failed = conv.reason;
      rejected.push({
        row: 0,
        maHang: unit.maHang,
        orderCode: '',
        reason: conv.reason,
      });
    } else if (!prev.failed) {
      prev.qty += conv.qty;
    }
    sold.set(unit.maHang, prev);
  }

  const apply: SalesPreviewLine[] = [];
  let unchanged = 0;
  let warningNegative = 0;

  const skuSet = new Set<string>([...sold.keys(), ...opts.stock.filter((s) => s.salesAppliedQty).map((s) => s.maHang)]);

  for (const maHang of skuSet) {
    const stock = stockByMa.get(maHang);
    if (!stock) continue;
    const soldRow = sold.get(maHang);
    if (soldRow?.failed) continue;
    const qtySold = soldRow?.qty ?? 0;
    const open = openingQty(stock);
    const qtyAfter = open - qtySold;
    const deltaSold = qtySold - (stock.salesAppliedQty || 0);
    if (Math.abs(deltaSold) < EPS && Math.abs(stock.qty - qtyAfter) < EPS) {
      unchanged++;
      continue;
    }
    const warning =
      qtyAfter < -EPS
        ? 'Tồn sổ sau trừ bán bị âm'
        : opts.countedSkus.has(maHang)
          ? 'Mã đã có lượt đếm — báo cáo dùng tồn sổ mới; lịch sử đếm và khu đã khóa giữ sys_qty lúc lưu'
          : '';
    if (qtyAfter < -EPS) warningNegative++;
    apply.push({
      maHang,
      tenHang: soldRow?.tenHang || stock.ten,
      dvt: stock.dvt,
      qtyBefore: stock.qty,
      qtySold,
      qtyAfter,
      openQty: open,
      salesAppliedBefore: stock.salesAppliedQty || 0,
      deltaSold,
      daKiem: opts.countedSkus.has(maHang),
      warning,
    });
  }

  apply.sort((a, b) => Math.abs(b.deltaSold) - Math.abs(a.deltaSold) || a.maHang.localeCompare(b.maHang, 'vi'));
  const desiredSold: Record<string, number> = {};
  for (const [maHang, row] of sold) {
    if (!row.failed) desiredSold[maHang] = row.qty;
  }
  return {
    apply,
    rejected,
    unchanged,
    soldSku: [...sold.values()].filter((s) => !s.failed).length,
    warningNegative,
    desiredSold,
  };
}

/** Mục tiêu SL bán ròng để RPC ghi. Mã quy đổi lỗi giữ SL đã áp trước đó. */
export function salesApplyTargets(
  preview: SalesPreviewResult,
  stock: StockBookRow[]
): { ma_hang: string; qty_sold: number }[] {
  const failed = new Set(preview.rejected.map((r) => r.maHang).filter(Boolean));
  const targets = new Map<string, number>();
  for (const [maHang, qty] of Object.entries(preview.desiredSold || {})) {
    targets.set(maHang, qty);
  }
  for (const row of stock) {
    if (failed.has(row.maHang)) {
      targets.set(row.maHang, row.salesAppliedQty || 0);
      continue;
    }
    if ((row.salesAppliedQty || 0) !== 0 && !targets.has(row.maHang)) {
      targets.set(row.maHang, 0);
    }
  }
  return [...targets.entries()]
    .filter(([, qty]) => Number.isFinite(qty))
    .map(([ma_hang, qty_sold]) => ({ ma_hang, qty_sold }));
}
