/**
 * Recompute tiền lệch: dùng Giá vốn MISA theo (mã, ĐVT); bỏ khỏi tổng tiền khi Giá vốn > Giá bán
 * cùng dòng (không thay bằng Giá bán).
 */
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import type { VarianceLine } from '../lib/panorama-variance';
import q4Leftover from '../data/q4-cu-leftover-snapshot.json';

const FETCH_FILE =
  process.env.PANORAMA_JSON_FILE ||
  '/home/ubuntu/.cursor/projects/agent-repos-kiem-ke-app/agent-tools/b8cd8a52-42b3-4f06-8022-6516ca1636b2.txt';
const STOCK_SQL_FILE = process.env.STOCK_SQL_FILE || '/tmp/pm-stock.json';
const OUT_FILE =
  process.env.OUT_FILE ||
  '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/internal/recompute-panorama-prices-checked.json';

const MISA_FILES = [
  '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/Nhap_khau_cap_nhat_thong_tin_hang_hoa (57).xlsx',
  '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/Nhap_khau_cap_nhat_thong_tin_hang_hoa (56).xlsx',
];

const STORE_WH: Record<string, string> = {
  'K9 Quận 4 Cũ': 'Q4_178',
  'K9 Quận 4 Mới': 'Q4_275',
  'K9 Quận 8': 'Q8',
  'K9 Phạm Hùng': 'PH',
  'K9 Quận 5': 'Q5',
  'K9 Quận 1': 'Q1',
  'K9 Quận 7': 'Q7',
};

const STORE_ORDER = Object.keys(STORE_WH);

export type MisaUnitRow = {
  maHang: string;
  dvt: string;
  giaVon: number;
  giaBan: number;
};

function normDvt(d: string) {
  return String(d || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

function normMa(ma: string) {
  return String(ma || '').trim().toUpperCase();
}

function loadMisaRows(): MisaUnitRow[] {
  const out: MisaUnitRow[] = [];
  for (const p of MISA_FILES) {
    if (!fs.existsSync(p)) continue;
    const wb = XLSX.readFile(p);
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {
      header: 1,
      defval: '',
    }) as unknown[][];
    const hdr = (rows[1] || []).map(String);
    const iMa = hdr.indexOf('Mã hàng hóa');
    const iDvt = hdr.indexOf('Đơn vị tính');
    const iCost = hdr.indexOf('Giá vốn');
    const iSale = hdr.indexOf('Giá bán');
    for (let r = 2; r < rows.length; r++) {
      const row = rows[r] || [];
      const ma = String(row[iMa] || '').trim();
      if (!ma) continue;
      const cost = Number(row[iCost]);
      const sale = Number(row[iSale]);
      const dvt = String(row[iDvt] || '').trim();
      if (!Number.isFinite(cost) || cost <= 0) continue;
      out.push({
        maHang: ma,
        dvt: dvt || '(trống)',
        giaVon: cost,
        giaBan: Number.isFinite(sale) && sale > 0 ? sale : 0,
      });
    }
  }
  return out;
}

function buildMisaIndex(rows: MisaUnitRow[]) {
  const byMaDvt = new Map<string, MisaUnitRow[]>();
  const byMa = new Map<string, MisaUnitRow[]>();
  for (const row of rows) {
    const ma = normMa(row.maHang);
    const key = `${ma}|${normDvt(row.dvt)}`;
    const list = byMaDvt.get(key) || [];
    list.push(row);
    byMaDvt.set(key, list);
    const listMa = byMa.get(ma) || [];
    listMa.push(row);
    byMa.set(ma, listMa);
  }
  return { byMaDvt, byMa };
}

function pickUnitRow(
  index: ReturnType<typeof buildMisaIndex>,
  maHang: string,
  dvt: string
): MisaUnitRow | null {
  const ma = normMa(maHang);
  const key = `${ma}|${normDvt(dvt)}`;
  const exact = index.byMaDvt.get(key);
  if (exact?.length) {
    return exact.reduce((a, b) => (a.giaVon < b.giaVon ? a : b));
  }
  const any = index.byMa.get(ma);
  if (!any?.length) return null;
  return any.reduce((a, b) => (a.giaVon < b.giaVon ? a : b));
}

type PriceDecision =
  | {
      usable: true;
      giaVon: number;
      giaBan: number;
      dvtMatched: string;
    }
  | {
      usable: false;
      reason: 'cost_above_sale';
      giaVon: number;
      giaBan: number;
      dvtMatched: string;
      excludedAmount: number;
    }
  | { usable: false; reason: 'no_misa_row'; excludedAmount: 0 };

function decidePrice(
  index: ReturnType<typeof buildMisaIndex>,
  line: VarianceLine
): PriceDecision {
  const row = pickUnitRow(index, line.maHang, line.dvt);
  if (!row) return { usable: false, reason: 'no_misa_row', excludedAmount: 0 };
  const qty = Math.abs(line.chenh);
  if (row.giaBan > 0 && row.giaVon > row.giaBan) {
    return {
      usable: false,
      reason: 'cost_above_sale',
      giaVon: row.giaVon,
      giaBan: row.giaBan,
      dvtMatched: row.dvt,
      excludedAmount: qty * row.giaVon,
    };
  }
  return {
    usable: true,
    giaVon: row.giaVon,
    giaBan: row.giaBan,
    dvtMatched: row.dvt,
  };
}

function stockUnitPrice(
  index: ReturnType<typeof buildMisaIndex>,
  maHang: string
): { amount: number; excluded: boolean; giaVon?: number; giaBan?: number } {
  const ma = normMa(maHang);
  const rows = index.byMa.get(ma);
  if (!rows?.length) return { amount: 0, excluded: false };
  const eligible = rows.filter((r) => r.giaBan <= 0 || r.giaVon <= r.giaBan);
  if (!eligible.length) {
    const worst = rows.reduce((a, b) => (a.giaVon > b.giaVon ? a : b));
    return { amount: 0, excluded: true, giaVon: worst.giaVon, giaBan: worst.giaBan };
  }
  const best = eligible.reduce((a, b) => (a.giaVon < b.giaVon ? a : b));
  return { amount: best.giaVon, excluded: false, giaVon: best.giaVon, giaBan: best.giaBan };
}

function main() {
  const misaRows = loadMisaRows();
  const index = buildMisaIndex(misaRows);

  const wrapper = JSON.parse(fs.readFileSync(FETCH_FILE, 'utf8'));
  const body = JSON.parse(wrapper.text);
  if (!body.success) throw new Error(body.error);
  const report = body.report as {
    varianceByStore: Record<string, { surplus: VarianceLine[]; shortage: VarianceLine[] }>;
    branchSummaries: Array<{ storeShort: string; countedSku: number; uncountedSku: number }>;
  };

  const excludedLines: {
    storeShort: string;
    maHang: string;
    tenHang: string;
    dvt: string;
    dvtMisaMatched: string;
    direction: 'shortage' | 'surplus';
    qty: number;
    giaVon: number;
    giaBan: number;
    excludedAmount: number;
  }[] = [];

  const branches: unknown[] = [];

  for (const storeShort of STORE_ORDER) {
    const wh = STORE_WH[storeShort];
    const meta = report.branchSummaries.find((b) => b.storeShort === storeShort);
    const bucket = report.varianceByStore[storeShort];
    const lines = bucket ? [...bucket.surplus, ...bucket.shortage] : [];

    let surplusQty = 0;
    let shortageQty = 0;
    let surplusAmount = 0;
    let shortageAmount = 0;
    let varianceLinesMissingGiaVon = 0;

    for (const line of lines) {
      const dec = decidePrice(index, line);
      const qty = Math.abs(line.chenh);
      if (line.chenh > 0) surplusQty += line.chenh;
      else if (line.chenh < 0) shortageQty += qty;

      if (dec.usable) {
        const amt = qty * dec.giaVon;
        if (line.chenh > 0) surplusAmount += amt;
        else shortageAmount += amt;
      } else if (dec.reason === 'cost_above_sale') {
        excludedLines.push({
          storeShort,
          maHang: line.maHang,
          tenHang: line.tenHang,
          dvt: line.dvt,
          dvtMisaMatched: dec.dvtMatched,
          direction: line.chenh > 0 ? 'surplus' : 'shortage',
          qty,
          giaVon: dec.giaVon,
          giaBan: dec.giaBan,
          excludedAmount: dec.excludedAmount,
        });
      } else {
        varianceLinesMissingGiaVon += 1;
      }
    }

    let stockQty = 0;
    let stockAmount = 0;
    let stockSkuMissing = 0;
    let stockSkuExcludedCostAboveSale = 0;

    if (fs.existsSync(STOCK_SQL_FILE)) {
      const stockRows = JSON.parse(fs.readFileSync(STOCK_SQL_FILE, 'utf8')) as {
        code: string;
        slug: string;
        qty: number;
      }[];
      const seenSku = new Set<string>();
      for (const r of stockRows) {
        if (r.code !== wh || !r.slug) continue;
        const q = Math.max(0, Number(r.qty) || 0);
        if (q <= 0) continue;
        stockQty += q;
        const sp = stockUnitPrice(index, r.slug);
        if (sp.excluded) {
          const key = normMa(r.slug);
          if (!seenSku.has(key)) {
            seenSku.add(key);
            stockSkuExcludedCostAboveSale += 1;
          }
          continue;
        }
        if (sp.amount > 0) stockAmount += q * sp.amount;
        else {
          const key = normMa(r.slug);
          if (!seenSku.has(key)) {
            seenSku.add(key);
            stockSkuMissing += 1;
          }
        }
      }
    }

    const pctShort =
      stockAmount > 0 && shortageAmount > 0 ? (shortageAmount / stockAmount) * 100 : null;
    const pctSur =
      stockAmount > 0 && surplusAmount > 0 ? (surplusAmount / stockAmount) * 100 : null;

    const branch: Record<string, unknown> = {
      storeShort,
      warehouseCode: wh,
      stockQty,
      stockAmountGiaVon: Math.round(stockAmount),
      stockSkuMissingGiaVon: stockSkuMissing,
      stockSkuExcludedCostAboveSale,
      shortageQty: Math.round(shortageQty),
      shortageAmountGiaVon: Math.round(shortageAmount),
      surplusQty: Math.round(surplusQty),
      surplusAmountGiaVon: Math.round(surplusAmount),
      pctShortageOfStockAmount: pctShort != null ? Math.round(pctShort * 100) / 100 : null,
      pctSurplusOfStockAmount: pctSur != null ? Math.round(pctSur * 100) / 100 : null,
      varianceLinesMissingGiaVon,
      countedSkuInSession: meta?.countedSku ?? null,
      uncountedSkuInSession: meta?.uncountedSku ?? null,
    };

    if (storeShort === 'K9 Quận 4 Cũ') {
      branch.q4CuPmStockLive = {
        note: 'Tồn PM warehouse Q4_178 từ stock_on_hand — không trộn với tồn sót sổ 178 Hoàng Diệu',
        stockQty,
        stockAmountGiaVon: Math.round(stockAmount),
      };
      branch.q4CuLeftoverBook178 = {
        note: 'Tồn sót sổ ma trận 178 Hoàng Diệu (phân tích, chưa chuyển Q7) — tách riêng khỏi PM',
        ...q4Leftover,
      };
    }

    branches.push(branch);
  }

  const q7Sample = excludedLines.find((e) => e.maHang === 'CTPCHI1063' && e.storeShort === 'K9 Quận 7');
  const sampleFromVariance = (() => {
    const bucket = report.varianceByStore['K9 Quận 7'];
    if (!bucket) return null;
    const line = bucket.shortage.find((l) => l.maHang === 'CTPCHI1063');
    if (!line) return null;
    const dec = decidePrice(index, line);
    return { line, decision: dec };
  })();

  const output = {
    script: 'scripts/recompute-panorama-prices-checked.ts',
    rule: 'Giá vốn MISA theo (mã, ĐVT). Nếu Giá vốn > Giá bán cùng dòng → không cộng tiền lệch; không dùng Giá bán thay.',
    pricingNote:
      'Chenh SL chỉ mã da_kiem trong danh muc; ma chua kiem KHONG vao thieu/du SL.',
    excludedLineCount: excludedLines.length,
    excludedAmountTotal: Math.round(excludedLines.reduce((s, e) => s + e.excludedAmount, 0)),
    excludedLines,
    branches,
    sampleCTPCHI1063: q7Sample || sampleFromVariance,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(output, null, 2), 'utf8');
  console.log('Wrote', OUT_FILE);
  console.log(JSON.stringify({ excludedLineCount: output.excludedLineCount, branches: output.branches }, null, 2));
}

main();