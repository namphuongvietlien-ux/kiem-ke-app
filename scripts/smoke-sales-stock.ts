/**
 * Smoke: đọc sổ bán hàng, lọc Quận 7, quy đổi ĐVT, tồn trước/sau, áp lại không trừ chồng.
 * Chạy: npx tsx scripts/smoke-sales-stock.ts
 * File mẫu đầy đủ (không commit): SMOKE_SALES_XLSX=/path/to/file.xlsx
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import * as XLSX from 'xlsx';
import {
  aggregateSalesLines,
  parseSalesLedgerFile,
  storeFromSalesRow,
} from '../lib/sales-ledger';
import { buildSalesPreview, convertSalesQtyToStockUnit, salesApplyTargets } from '../lib/sales-stock';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

function sampleWorkbook(): ArrayBuffer {
  const rows: (string | number)[][] = [
    ['SỔ CHI TIẾT BÁN HÀNG'],
    ['Từ ngày 05/12/2026 đến ngày 17/12/2026'],
    [],
    ['Ngày', 'Mã đơn hàng eShop', 'Số hóa đơn', 'Mã hàng hóa', 'Tên hàng hóa', 'Nhóm hàng hóa', 'Đơn vị tính', 'Số lượng', 'NV Thu ngân', 'Kênh bán'],
    ['05/12/2026', 'Q7-ĐH000001', '1', 'SKU-A', 'Hàng A', 'HH', 'Gói', 2, 'Thu ngân Q7', 'Cửa hàng'],
    ['06/12/2026', 'Q7-ĐH000002', '2', 'SKU-A', 'Hàng A', 'HH', 'Gói', 1, 'Thu ngân Q7', 'Cửa hàng'],
    ['06/12/2026', 'Q7-ĐH000003', '', 'SKU-B', 'Hàng B', 'HH', 'Vỉ', 3, '', 'Shopee'],
    ['06/12/2026', '0001-ĐH000009', '9', 'SKU-A', 'Hàng A', 'HH', 'Gói', 9, 'Thu ngân DDKD001', 'Cửa hàng'],
    ['07/12/2026', 'Q7-ĐH000004TH', '4', 'SKU-A', 'Hàng A', 'HH', 'Gói', -1, 'Thu ngân Q7', 'Cửa hàng'],
    ['07/12/2026', 'Q7-ĐH000005', '5', 'ĐT001-1', 'DV Khám', 'Điều Trị', 'Lần', 1, 'Thu ngân Q7', 'Cửa hàng'],
    ['04/12/2026', 'Q7-ĐH000000', '0', 'SKU-A', 'Hàng A', 'HH', 'Gói', 4, 'Thu ngân Q7', 'Cửa hàng'],
    ['08/12/2026', 'Q7-ĐH000006', '6', 'SKU-C', 'Hàng C', 'HH', 'Hộp', 1, 'Thu ngân Q7', 'Cửa hàng'],
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'SỔ CHI TIẾT BÁN HÀNG');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | Uint8Array;
  if (out instanceof ArrayBuffer) return out;
  const copy = new Uint8Array(out.byteLength);
  copy.set(out);
  return copy.buffer;
}

async function main() {
  assert(storeFromSalesRow('Q7-ĐH029719', 'Thu ngân Q7') === 'Kho Địa điểm kinh doanh Q7', 'Q7 order');
  assert(storeFromSalesRow('Q7-ĐH028592', '') === 'Kho Địa điểm kinh doanh Q7', 'Q7 shopee');
  assert(storeFromSalesRow('0001-ĐH031531', 'Thu ngân DDKD001') === 'Kho Địa điểm kinh doanh 01', 'Q4 order');

  const parsed = await parseSalesLedgerFile(sampleWorkbook(), 'Kho Địa điểm kinh doanh Q7');
  assert(parsed.headerRow === 4, `header row ${parsed.headerRow}`);
  assert(parsed.storeRows === 7, `Q7 rows ${parsed.storeRows}`);
  assert(parsed.otherStoreRows === 1, `other store ${parsed.otherStoreRows}`);

  const agg = aggregateSalesLines(parsed.lines, '2026-12-05', '2026-12-07');
  assert(agg.skippedBefore === 1, 'skip sales before from-date');
  assert(agg.skippedAfter === 1, 'skip sales after through-date');
  const skuA = agg.bySkuUnit.find((r) => r.maHang === 'SKU-A');
  assert(skuA && skuA.qty === 2, `SKU-A net sold ${skuA?.qty} (2+1-1)`);

  const conv = convertSalesQtyToStockUnit('Vỉ', 3, 'Viên', [{ maHang: 'SKU-B', dvt: 'Vỉ', tyLe: 2 }]);
  assert(conv.ok && conv.qty === 6, 'convert Vỉ to Viên');
  const badConv = convertSalesQtyToStockUnit('Hộp', 1, 'Viên', []);
  assert(!badConv.ok, 'reject unknown unit');

  const stock = [
    { maHang: 'SKU-A', ten: 'Hàng A', dvt: 'Gói', qty: 10, openQty: null, salesAppliedQty: 0 },
    { maHang: 'SKU-B', ten: 'Hàng B', dvt: 'Viên', qty: 20, openQty: null, salesAppliedQty: 0 },
    { maHang: 'SKU-C', ten: 'Hàng C', dvt: 'Viên', qty: 5, openQty: null, salesAppliedQty: 0 },
  ];
  const preview = buildSalesPreview({
    units: agg.bySkuUnit,
    stock,
    alts: [{ maHang: 'SKU-B', dvt: 'Vỉ', tyLe: 2 }],
    countedSkus: new Set(['SKU-A']),
  });
  const lineA = preview.apply.find((r) => r.maHang === 'SKU-A');
  assert(lineA && lineA.qtyBefore === 10 && lineA.qtyAfter === 8, 'SKU-A book 10 -> 8');
  const lineB = preview.apply.find((r) => r.maHang === 'SKU-B');
  assert(lineB && lineB.qtySold === 6 && lineB.qtyAfter === 14, 'SKU-B converted sold 6');
  assert(preview.rejected.some((r) => r.maHang === 'ĐT001-1'), 'service SKU rejected');
  assert(lineA?.daKiem, 'counted SKU flagged');

  const stockAfter = stock.map((s) => {
    const line = preview.apply.find((r) => r.maHang === s.maHang);
    if (!line) return { ...s, openQty: s.qty, salesAppliedQty: 0 };
    return { ...s, qty: line.qtyAfter, openQty: line.openQty, salesAppliedQty: line.qtySold };
  });
  const preview2 = buildSalesPreview({
    units: agg.bySkuUnit,
    stock: stockAfter,
    alts: [{ maHang: 'SKU-B', dvt: 'Vỉ', tyLe: 2 }],
    countedSkus: new Set(['SKU-A']),
  });
  assert(preview2.apply.length === 0, 'reapply same sales does not change book again');
  const targets = salesApplyTargets(preview2, stockAfter);
  assert(
    targets.every((t) => {
      const row = stockAfter.find((s) => s.maHang === t.ma_hang);
      return row && Math.abs((row.salesAppliedQty || 0) - t.qty_sold) < 1e-9;
    }),
    'reapply targets keep already applied sold qty'
  );

  const later = aggregateSalesLines(parsed.lines, '2026-12-05', '2026-12-08');
  const preview3 = buildSalesPreview({
    units: later.bySkuUnit,
    stock: stockAfter,
    alts: [{ maHang: 'SKU-B', dvt: 'Vỉ', tyLe: 2 }],
    countedSkus: new Set(['SKU-A']),
  });
  assert(preview3.rejected.some((r) => r.maHang === 'SKU-C'), 'later file still rejects SKU-C');

  const fixture = process.env.SMOKE_SALES_XLSX || '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/SỔ CHI TIẾT BÁN HÀNG (44).xlsx';
  if (existsSync(fixture)) {
    const buf = readFileSync(fixture);
    const real = await parseSalesLedgerFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), 'Kho Địa điểm kinh doanh Q7');
    assert(real.headerRow === 4, 'real header row 4');
    assert(real.storeRows > 4000, `real Q7 rows ${real.storeRows}`);
    assert(real.otherStoreRows > 10000, `real other store rows ${real.otherStoreRows}`);
    assert(real.dateMin === '2026-12-05' && real.dateMax === '2026-12-17', `real dates ${real.dateMin} ${real.dateMax}`);
    const q7 = aggregateSalesLines(real.lines, '2026-12-05', '2026-12-17');
    assert(q7.included.length === real.storeRows, 'all Q7 rows in file date range');
    const returns = real.lines.filter((l) => l.isReturn).length;
    assert(returns === 0, 'sample Q7 file has no returns');
    console.log(
      `real workbook: Q7 ${real.storeRows} rows, other stores ${real.otherStoreRows}, SKU-units ${q7.bySkuUnit.length}, parse rejects ${real.rejected.length}`
    );
  } else {
    console.log('real workbook not present; sample fixture only');
  }

  console.log('smoke-sales-stock: OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
