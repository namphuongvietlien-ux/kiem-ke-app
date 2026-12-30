/**
 * Đọc file nhập khẩu «cập nhật thông tin hàng hóa» (cột Giá vốn) → data/purchase-price-misa.json
 * Chạy: npx tsx scripts/build-misa-purchase-prices.ts [đường_dẫn_file ...]
 */
import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';

const defaults = [
  path.resolve(
    process.cwd(),
    '../stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/Nhap_khau_cap_nhat_thong_tin_hang_hoa (57).xlsx'
  ),
  path.resolve(
    process.cwd(),
    '../stores/bc-ec95d99c-352b-4cd8-a816-64b76ce9a654/uploads/Nhap_khau_cap_nhat_thong_tin_hang_hoa (56).xlsx'
  ),
];

const inputs = process.argv.slice(2).length ? process.argv.slice(2) : defaults;

const byKey = new Map<string, { price: number; sourceFile: string }>();

function setPrice(key: string, price: number, sourceFile: string) {
  const k = String(key || '').trim();
  if (!k || !Number.isFinite(price) || price <= 0) return;
  const prev = byKey.get(k.toUpperCase());
  if (!prev || price > 0) byKey.set(k.toUpperCase(), { price, sourceFile });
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
  const iCost = hdr.indexOf('Giá vốn');
  const iParent = hdr.indexOf('Mã hàng hóa cha');
  const iBc = hdr.indexOf('Mã vạch');
  const file = path.basename(p);
  for (let r = 2; r < rows.length; r++) {
    const row = rows[r] || [];
    const ma = String(row[iMa] || '').trim();
    const cost = Number(row[iCost]);
    if (!ma || !Number.isFinite(cost) || cost <= 0) continue;
    setPrice(ma, cost, file);
    setPrice(String(row[iParent] || '').trim(), cost, file);
    setPrice(String(row[iBc] || '').trim(), cost, file);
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