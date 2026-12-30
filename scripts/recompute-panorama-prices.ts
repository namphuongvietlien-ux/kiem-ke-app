/**
 * Tái tính tiền từ JSON /api/panorama-report (production) + logic giá PR #36.
 * In stdout JSON (không format bảng tay).
 *
 * Tồn PM: đọc stock_on_hand từ Supabase (truyền file SQL tùy chọn) hoặc ước từ report.branchSummaries.warehouseStockQty.
 */
import fs from 'fs';
import { purchaseUnitPrice, type PurchasePriceSource } from '../lib/purchase-price';
import type { VarianceLine } from '../lib/panorama-variance';

const FETCH_FILE =
  process.env.PANORAMA_JSON_FILE ||
  '/home/ubuntu/.cursor/projects/agent-repos-kiem-ke-app/agent-tools/b8cd8a52-42b3-4f06-8022-6516ca1636b2.txt';

const STOCK_SQL_FILE = process.env.STOCK_SQL_FILE || '';

const STORE_WH: Record<string, string> = {
  'K9 Quận 7': 'Q7',
  'K9 Quận 4 Mới': 'Q4_275',
  'K9 Quận 8': 'Q8',
  'K9 Phạm Hùng': 'PH',
  'K9 Quận 5': 'Q5',
  'K9 Quận 1': 'Q1',
  'K9 Quận 4 Cũ': 'Q4_178',
};

const emptyCatalog = new Map();

function priceLine(l: VarianceLine) {
  const p = purchaseUnitPrice(emptyCatalog, l.maHang);
  const chenhAmount = p.unitPrice != null ? Math.abs(l.chenh) * p.unitPrice : null;
  return { ...l, purchasePrice: p.unitPrice, priceSource: p.source, chenhAmount };
}

function sumVariance(lines: ReturnType<typeof priceLine>[]) {
  let surplusQty = 0;
  let shortageQty = 0;
  let surplusAmount = 0;
  let shortageAmount = 0;
  let noPriceLines = 0;
  for (const l of lines) {
    if (l.chenh > 0) {
      surplusQty += l.chenh;
      if (l.chenhAmount != null) surplusAmount += l.chenhAmount;
      else noPriceLines += 1;
    } else if (l.chenh < 0) {
      shortageQty += Math.abs(l.chenh);
      if (l.chenhAmount != null) shortageAmount += l.chenhAmount;
      else noPriceLines += 1;
    }
  }
  return { surplusQty, shortageQty, surplusAmount, shortageAmount, noPriceLines };
}

function loadPmStock(): Map<string, { qty: number; amount: number; noPriceLines: number }> {
  const byWh = new Map<string, { qty: number; amount: number; noPriceLines: number }>();
  if (STOCK_SQL_FILE && fs.existsSync(STOCK_SQL_FILE)) {
    const rows = JSON.parse(fs.readFileSync(STOCK_SQL_FILE, 'utf8')) as {
      code: string;
      slug: string;
      qty: number;
    }[];
    for (const r of rows) {
      const q = Math.max(0, Number(r.qty) || 0);
      if (q <= 0) continue;
      const bucket = byWh.get(r.code) || { qty: 0, amount: 0, noPriceLines: 0 };
      bucket.qty += q;
      const p = purchaseUnitPrice(emptyCatalog, r.slug);
      if (p.hasPrice && p.unitPrice != null) bucket.amount += q * p.unitPrice;
      else bucket.noPriceLines += 1;
      byWh.set(r.code, bucket);
    }
  }
  return byWh;
}

function main() {
  const wrapper = JSON.parse(fs.readFileSync(FETCH_FILE, 'utf8'));
  const body = JSON.parse(wrapper.text);
  if (!body.success) throw new Error(body.error);
  const report = body.report as {
    branchSummaries: Array<{
      storeShort: string;
      warehouseCode: string;
      warehouseStockQty: number;
      countedSku: number;
      uncountedSku: number;
    }>;
    varianceByStore: Record<string, { surplus: VarianceLine[]; shortage: VarianceLine[] }>;
    followup: {
      inventory: Array<{ storeShort: string; totalValue: number; priceSource: string }>;
      inventoryTotals: { totalValue: number };
    };
  };

  const pmStock = loadPmStock();

  const branches: unknown[] = [];
  let sampleQ7Short: unknown = null;

  const storeOrder = [
    'K9 Quận 4 Cũ',
    'K9 Quận 4 Mới',
    'K9 Quận 8',
    'K9 Phạm Hùng',
    'K9 Quận 5',
    'K9 Quận 1',
    'K9 Quận 7',
  ];

  for (const storeShort of storeOrder) {
    const wh = STORE_WH[storeShort];
    const meta = report.branchSummaries.find((b) => b.storeShort === storeShort);
    const bucket = report.varianceByStore[storeShort];
    const priced = bucket
      ? [...bucket.surplus, ...bucket.shortage].map(priceLine)
      : [];
    const v = sumVariance(priced);

    const pm = pmStock.get(wh);
    const stockQty = pm?.qty ?? meta?.warehouseStockQty ?? 0;
    const stockAmount = pm?.amount ?? 0;
    const stockNoPrice = pm?.noPriceLines ?? 0;

    const pctShort = stockAmount > 0 && v.shortageAmount > 0 ? (v.shortageAmount / stockAmount) * 100 : null;
    const pctSurplus = stockAmount > 0 && v.surplusAmount > 0 ? (v.surplusAmount / stockAmount) * 100 : null;

    branches.push({
      storeShort,
      warehouseCode: wh,
      stockQty,
      stockAmountGiaVon: Math.round(stockAmount),
      stockSkuMissingGiaVon: stockNoPrice,
      shortageQty: Math.round(v.shortageQty),
      shortageAmountGiaVon: Math.round(v.shortageAmount),
      surplusQty: Math.round(v.surplusQty),
      surplusAmountGiaVon: Math.round(v.surplusAmount),
      pctShortageOfStockAmount: pctShort != null ? Math.round(pctShort * 100) / 100 : null,
      pctSurplusOfStockAmount: pctSurplus != null ? Math.round(pctSurplus * 100) / 100 : null,
      varianceLinesMissingGiaVon: v.noPriceLines,
      countedSkuInSession: meta?.countedSku ?? null,
      uncountedSkuInSession: meta?.uncountedSku ?? null,
      hasInventorySession: Boolean(meta?.countedSku),
    });

    if (storeShort === 'K9 Quận 7' && bucket?.shortage?.length) {
      const pricedShort = bucket.shortage.map(priceLine).sort((a, b) => (b.chenhAmount || 0) - (a.chenhAmount || 0));
      const top = pricedShort[0];
      if (top)
        sampleQ7Short = {
          maHang: top.maHang,
          tenHang: top.tenHang,
          dvt: top.dvt,
          countedQty: top.counted,
          bookOrPmQty: top.warehouseQty,
          unitPriceGiaVon: top.purchasePrice,
          priceFieldSource: top.priceSource as PurchasePriceSource,
          shortageQtyLine: Math.abs(top.chenh),
          shortageAmountGiaVon: top.chenhAmount,
        };
    }
  }

  const invSale = report.followup?.inventoryTotals?.totalValue;
  const invByStore = report.followup?.inventory ?? [];

  console.log(
    JSON.stringify(
      {
        script: 'scripts/recompute-panorama-prices.ts',
        pricingNote:
          'Chenh chi gom ma da_kiem trong danh muc; ma chua kiem KHONG vao thieu/du SL. Gia: misa file cot Gia von (ma hang chinh), khong gia ban.',
        followupInventoryTotalSaleOrMixed: invSale,
        followupInventoryByStore: invByStore,
        branches,
        sampleQ7LargestShortageLine: sampleQ7Short,
      },
      null,
      2
    )
  );
}

main();