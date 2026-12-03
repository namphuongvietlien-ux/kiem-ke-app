// Đọc file Excel xuất từ phần mềm bán hàng (danh mục hàng hóa + tổng hợp tồn kho).
// Phần đọc file chạy ở trình duyệt (admin chọn file); server chỉ nhận dữ liệu đã đọc và kiểm tra lại bằng các hàm sanitize*.
import { findStore } from '@/lib/stores';
import { parseQty } from '@/lib/qty';

export type StockRow = { ma_hang: string; ten: string; dvt: string; qty: number };
export type CatalogRow = { ma_hang: string; ma_vach: string; ten: string; dvt: string; catalog_kind?: 'in' | 'out' };
export type AltBarcodeRow = { ma_hang: string; ma_vach: string; dvt: string; ty_le: number | null };

export const MAX_STOCK_ROWS = 30000;
export const MAX_CATALOG_ROWS = 40000;

type Cell = string | number | boolean | null | undefined;

const text = (v: Cell): string => String(v ?? '').trim();

const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();

const cleanCode = (v: Cell): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v)) : '';
  let s = text(v);
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
};

async function readFirstSheet(buf: ArrayBuffer, preferredSheet?: RegExp): Promise<Cell[][]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buf, { type: 'array' });
  const name = (preferredSheet && wb.SheetNames.find((n) => preferredSheet.test(fold(n)))) || wb.SheetNames[0];
  if (!name) throw new Error('File Excel không có sheet nào');
  return XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' }) as Cell[][];
}

function findHeader(rows: Cell[][], mustHave: RegExp[]): number {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const cells = (rows[i] || []).map((c) => fold(text(c)));
    if (mustHave.every((re) => cells.some((c) => re.test(c)))) return i;
  }
  return -1;
}

const colIndex = (header: Cell[], re: RegExp): number => header.findIndex((c) => re.test(fold(text(c))));

export type StockParse = {
  rows: StockRow[]; // chỉ của kho được chọn, đã cộng gộp theo mã hàng
  period: string; // dòng "Từ ngày ... đến ngày ..." trong file
  storeCounts: Record<string, number>; // số dòng theo từng kho có trong file
  matchedRows: number;
  totalQty: number;
};

// File "TỔNG HỢP TỒN KHO" (xuất tất cả kho): dòng của kho có cột A = "Kho ..." (khớp tên kho), cột "Cuối kỳ" là tồn.
// Các dòng cột A là tên hàng (không phải "Kho ...") là dòng tổng cộng của mặt hàng, bỏ qua.
export async function parseStockFile(buf: ArrayBuffer, storeName: string): Promise<StockParse> {
  const grid = await readFirstSheet(buf);
  const h = findHeader(grid, [/ma hang/, /cuoi ky/]);
  if (h < 0) throw new Error('Không nhận ra file tồn kho: thiếu cột "Mã hàng hóa" và "Cuối kỳ". Hãy dùng file "Tổng hợp tồn kho" xuất từ phần mềm.');
  const header = grid[h];
  const iMa = colIndex(header, /^ma hang/);
  const iDvt = colIndex(header, /don vi/);
  const iQty = colIndex(header, /cuoi ky/);
  if (iMa < 0 || iQty < 0) throw new Error('Không tìm thấy cột "Mã hàng hóa" / "Cuối kỳ" trong file tồn kho.');

  const wanted = findStore(storeName)?.name ?? storeName;
  const period = grid.slice(0, h).map((r) => text(r?.[0])).find((s) => /tu ngay/.test(fold(s))) || '';
  const storeCounts: Record<string, number> = {};
  const merged = new Map<string, StockRow>();
  let matchedRows = 0;

  for (let i = h + 1; i < grid.length; i++) {
    const row = grid[i] || [];
    const kho = text(row[0]);
    const ma = text(row[iMa]);
    if (!ma || /^\(\d+\)$/.test(ma) || !/^kho\b/i.test(kho)) continue;
    storeCounts[kho] = (storeCounts[kho] || 0) + 1;
    if ((findStore(kho)?.name ?? kho) !== wanted) continue;

    const qty = typeof row[iQty] === 'number' ? (row[iQty] as number) : parseQty(row[iQty]);
    if (!Number.isFinite(qty)) continue;
    matchedRows++;
    const prev = merged.get(ma);
    if (prev) {
      prev.qty += qty;
    } else {
      merged.set(ma, { ma_hang: ma, ten: '', dvt: iDvt >= 0 ? text(row[iDvt]) : '', qty });
    }
  }

  // Tên hàng: dòng của kho không có tên (cột A là tên kho). Lấy tên từ dòng tổng cộng cùng mã hàng.
  const names = new Map<string, string>();
  for (let i = h + 1; i < grid.length; i++) {
    const row = grid[i] || [];
    const ma = text(row[iMa]);
    const a = text(row[0]);
    if (ma && a && !/^kho\b/i.test(a) && !/^\(\d+\)$/.test(ma)) names.set(ma, a);
  }
  for (const r of merged.values()) r.ten = names.get(r.ma_hang) || '';

  const rows = [...merged.values()];
  return { rows, period, storeCounts, matchedRows, totalQty: rows.reduce((s, r) => s + r.qty, 0) };
}

export type CatalogParse = { products: CatalogRow[]; alt: AltBarcodeRow[]; skipped: number };

// File "Nhập khẩu cập nhật thông tin hàng hóa": dòng có tên hàng = sản phẩm; dòng không có tên nhưng có mã vạch + tỉ lệ quy đổi
// = mã vạch của đơn vị tính khác (hộp/thùng...) của cùng mã hàng.
export async function parseCatalogFile(buf: ArrayBuffer): Promise<CatalogParse> {
  const grid = await readFirstSheet(buf, /nhap khau|thong tin/);
  const h = findHeader(grid, [/^ma hang hoa$/, /^ten hang hoa$/]);
  if (h < 0) throw new Error('Không nhận ra file danh mục: thiếu cột "Mã hàng hóa" và "Tên hàng hóa". Hãy dùng file "Nhập khẩu cập nhật thông tin hàng hóa".');
  const header = grid[h];
  const iMa = colIndex(header, /^ma hang hoa$/);
  const iVach = colIndex(header, /^ma vach$/);
  const iTen = colIndex(header, /^ten hang hoa$/);
  const iDvt = colIndex(header, /^don vi tinh$/);
  const iRatio = colIndex(header, /ty le quy doi/);

  const products = new Map<string, CatalogRow>();
  const alt: AltBarcodeRow[] = [];
  let skipped = 0;
  for (let i = h + 1; i < grid.length; i++) {
    const row = grid[i] || [];
    const ma = text(row[iMa]);
    if (!ma) {
      skipped++;
      continue;
    }
    const ten = iTen >= 0 ? text(row[iTen]) : '';
    const vach = iVach >= 0 ? cleanCode(row[iVach]) : '';
    const dvt = iDvt >= 0 ? text(row[iDvt]) : '';
    if (ten) {
      products.set(ma, { ma_hang: ma, ma_vach: vach, ten, dvt: dvt || '-' });
    } else if (vach) {
      const ratio = iRatio >= 0 ? Number(row[iRatio]) : NaN;
      alt.push({ ma_hang: ma, ma_vach: vach, dvt: dvt || '-', ty_le: Number.isFinite(ratio) && ratio > 0 ? ratio : null });
    } else {
      skipped++;
    }
  }
  if (products.size === 0) throw new Error('File danh mục không có dòng sản phẩm nào (cột "Tên hàng hóa" trống).');
  return { products: [...products.values()], alt, skipped };
}

// ---------------------------------------------------------------------------
// Kiểm tra lại dữ liệu ở server (không tin dữ liệu từ trình duyệt)
// ---------------------------------------------------------------------------
// Lỗi dữ liệu đầu vào => HTTP 400 (xem fail() trong lib/supabase.ts: mã 22023)
const invalid = (message: string) => Object.assign(new Error(message), { code: '22023' });

const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export function sanitizeStockRows(input: unknown): StockRow[] {
  if (!Array.isArray(input)) throw invalid('Dữ liệu tồn kho không hợp lệ');
  if (input.length > MAX_STOCK_ROWS) throw invalid(`File tồn kho quá lớn (tối đa ${MAX_STOCK_ROWS} dòng cho 1 kho)`);
  const merged = new Map<string, StockRow>();
  for (const raw of input as Record<string, unknown>[]) {
    const ma = str(raw?.ma_hang, 100);
    const qty = Number(raw?.qty);
    if (!ma || !Number.isFinite(qty)) continue;
    const prev = merged.get(ma);
    if (prev) prev.qty += qty;
    else merged.set(ma, { ma_hang: ma, ten: str(raw?.ten, 500), dvt: str(raw?.dvt, 50), qty });
  }
  return [...merged.values()];
}

export function sanitizeCatalog(products: unknown, alt: unknown): { products: CatalogRow[]; alt: AltBarcodeRow[] } {
  if (!Array.isArray(products) || (alt !== undefined && !Array.isArray(alt))) throw invalid('Dữ liệu danh mục không hợp lệ');
  if (products.length > MAX_CATALOG_ROWS || ((alt as unknown[] | undefined)?.length ?? 0) > MAX_CATALOG_ROWS) {
    throw invalid('File danh mục quá lớn');
  }
  const map = new Map<string, CatalogRow>();
  for (const raw of products as Record<string, unknown>[]) {
    const ma = str(raw?.ma_hang, 100);
    const ten = str(raw?.ten, 500);
    if (!ma || !ten) continue;
    map.set(ma, { ma_hang: ma, ma_vach: str(raw?.ma_vach, 100), ten, dvt: str(raw?.dvt, 50) || '-' });
  }
  const altRows: AltBarcodeRow[] = [];
  for (const raw of ((alt as Record<string, unknown>[] | undefined) ?? [])) {
    const ma = str(raw?.ma_hang, 100);
    const vach = str(raw?.ma_vach, 100);
    if (!ma || !vach) continue;
    const ratio = Number(raw?.ty_le);
    altRows.push({ ma_hang: ma, ma_vach: vach, dvt: str(raw?.dvt, 50) || '-', ty_le: Number.isFinite(ratio) && ratio > 0 ? ratio : null });
  }
  return { products: [...map.values()], alt: altRows };
}
