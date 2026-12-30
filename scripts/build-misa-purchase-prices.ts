/**
 * Đọc file nhập khẩu «cập nhật thông tin hàng hóa» (cột Giá vốn) → data/purchase-price-misa.json
 * Chạy: npx tsx scripts/build-misa-purchase-prices.ts [đường_dẫn_file ...]
 */
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';

const defaults = [
  '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/Nhap_khau_cap_nhat_thong_tin_hang_hoa (57).xlsx',
  '/cursor/stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/Nhap_khau_cap_nhat_thong_tin_hang_hoa (56).xlsx',
].map((p) => path.resolve(p));

const inputs = process.argv.slice(2).length ? process.argv.slice(2) : defaults;

/** Chỉ khóa theo Mã hàng hóa — không gắn barcode/parent để tránh lệch ĐVT (hộp vs viên). */
const byKey = new Map<string, { price: number; sourceFile: string }>();

/** Theo (mã, ĐVT) — dùng báo cáo panorama khi khớp đơn vị đếm. */
const unitRows = new Map<
  string,
  { maHang: string; dvt: string; giaVon: number; giaBan: number; sourceFile: string }
>();

function setPrice(maHang: string, price: number, sourceFile: string) {
  const k = String(maHang || '').trim();
  if (!k || !Number.isFinite(price) || price <= 0) return;
  const key = k.toUpperCase();
  const prev = byKey.get(key);
  if (!prev || price < prev.price) byKey.set(key, { price, sourceFile });
}

for (const p of inputs) {
  if (!fs.existsSync(p)) {
    console.warn('Bỏ qua (không tìm thấy):', p);
    continue;
  }
  const wb = XLSX.readFile(p);
  const sh = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sh, { header: 1, defval: '' }) as unknown[][];
  const hdr = (rows[1] || []).map(String);
  const iMa = hdr.indexOf('Mã hàng hóa');
  const iDvt = hdr.indexOf('Đơn vị tính');
  const iCost = hdr.indexOf('Giá vốn');
  const iSale = hdr.indexOf('Giá bán');
  const file = path.basename(p);
  for (let r = 2; r < rows.length; r++) {
    const row = rows[r] || [];
    const ma = String(row[iMa] || '').trim();
    const cost = Number(row[iCost]);
    if (!ma || !Number.isFinite(cost) || cost <= 0) continue;
    setPrice(ma, cost, file);
    const dvt = String(row[iDvt] || '').trim() || '(trống)';
    const sale = Number(row[iSale]);
    const unitKey = `${ma.toUpperCase()}|${dvt}`;
    const prevU = unitRows.get(unitKey);
    const saleN = Number.isFinite(sale) && sale > 0 ? sale : 0;
    if (!prevU || cost < prevU.giaVon) {
      unitRows.set(unitKey, { maHang: ma, dvt, giaVon: cost, giaBan: saleN, sourceFile: file });
    }
  }
}

const prices = Object.fromEntries([...byKey.entries()].sort((a, b) => a[0].localeCompare(b[0])));
const out = path.join(process.cwd(), 'data/purchase-price-misa.json');
fs.writeFileSync(
  out,
  JSON.stringify(
    {
      source:
        'File nhập khẩu cập nhật thông tin hàng hóa (MISA/eShop) — cột «Giá vốn», không dùng cột Giá bán',
      sourceFiles: inputs.map((p) => path.basename(p)),
      builtAt: new Date().toISOString(),
      skuCount: Object.keys(prices).length,
      prices,
    },
    null,
    2
  )
);
console.log('Wrote', out, Object.keys(prices).length, 'keys');

const unitsOut = path.join(process.cwd(), 'data/purchase-price-misa-units.json');
const unitsList = [...unitRows.values()].sort((a, b) =>
  `${a.maHang}|${a.dvt}`.localeCompare(`${b.maHang}|${b.dvt}`, 'vi')
);
fs.writeFileSync(
  unitsOut,
  JSON.stringify(
    {
      source:
        'File nhập khẩu — cột Giá vốn và Giá bán theo từng (Mã hàng hóa, Đơn vị tính)',
      sourceFiles: inputs.map((p) => path.basename(p)),
      builtAt: new Date().toISOString(),
      rowCount: unitsList.length,
      rows: unitsList,
    },
    null,
    2
  )
);
console.log('Wrote', unitsOut, unitsList.length, 'unit rows');