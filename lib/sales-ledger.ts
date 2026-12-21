// Đọc sổ chi tiết bán hàng (MISA / eShop) để trừ tồn sổ đợt kiểm kê đang mở.
// File mẫu: «SỔ CHI TIẾT BÁN HÀNG» — header hàng 4, một dòng = một mặt hàng trên đơn.
import { findStore } from '@/lib/stores';
import { parseQty } from '@/lib/qty';

type Cell = string | number | boolean | Date | null | undefined;

const text = (v: Cell): string => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const dd = String(v.getDate()).padStart(2, '0');
    const mm = String(v.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${v.getFullYear()}`;
  }
  return String(v ?? '').trim();
};

export const foldSales = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const cleanCode = (v: Cell): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v)) : '';
  let s = text(v);
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
};

/** Ngày lịch dd/mm/yyyy, Date, hoặc serial Excel. */
export function parseSalesDate(v: Cell): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 20000 && v < 80000) {
    const utc = Date.UTC(1899, 11, 30) + Math.round(v) * 86400000;
    const d = new Date(utc);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  const s = text(v);
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    const yy = Number(m[3]);
    if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
      return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

export function isoDateInVietnam(isoTs: string | null | undefined): string | null {
  if (!isoTs) return null;
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Tiền tố mã đơn eShop → tên kho gốc. */
const ORDER_PREFIX_STORE: Record<string, string> = {
  Q7: 'Kho Địa điểm kinh doanh Q7',
  '0001': 'Kho Địa điểm kinh doanh 01',
  '0002': 'Kho Địa điểm kinh doanh 02',
  '0003': 'Kho Địa điểm kinh doanh 03',
  '0004': 'Kho Địa điểm kinh doanh 04',
  '0005': 'Kho Địa điểm kinh doanh 05',
  '0006': 'Kho Địa điểm kinh doanh 06',
};

const CASHIER_STORE: { re: RegExp; store: string }[] = [
  { re: /thu ngan q7/, store: 'Kho Địa điểm kinh doanh Q7' },
  { re: /ddkd001/, store: 'Kho Địa điểm kinh doanh 01' },
  { re: /ddkd002/, store: 'Kho Địa điểm kinh doanh 02' },
  { re: /ddkd003/, store: 'Kho Địa điểm kinh doanh 03' },
  { re: /ddkd004/, store: 'Kho Địa điểm kinh doanh 04' },
  { re: /ddkd005/, store: 'Kho Địa điểm kinh doanh 05' },
  { re: /ddkd006/, store: 'Kho Địa điểm kinh doanh 06' },
];

export function storeFromSalesRow(orderCode: string, cashier: string): string | null {
  const order = String(orderCode || '').trim();
  const prefix = order.split('-')[0]?.trim().toUpperCase() || '';
  if (prefix && ORDER_PREFIX_STORE[prefix]) return ORDER_PREFIX_STORE[prefix];
  const folded = foldSales(cashier);
  for (const row of CASHIER_STORE) {
    if (row.re.test(folded)) return row.store;
  }
  return null;
}

export function isReturnOrder(orderCode: string, qty: number): boolean {
  if (qty < 0) return true;
  return /TH$/i.test(String(orderCode || '').trim());
}

export type SalesLedgerLine = {
  row: number;
  date: string;
  orderCode: string;
  maHang: string;
  tenHang: string;
  dvt: string;
  qty: number;
  cashier: string;
  channel: string;
  storeName: string;
  isReturn: boolean;
};

export type SalesReject = {
  row: number;
  maHang: string;
  orderCode: string;
  reason: string;
};

export type SalesLedgerParse = {
  sheetName: string;
  headerRow: number;
  period: string;
  dateMin: string | null;
  dateMax: string | null;
  totalDataRows: number;
  storeRows: number;
  otherStoreRows: number;
  lines: SalesLedgerLine[];
  rejected: SalesReject[];
};

async function readSalesSheet(buf: ArrayBuffer): Promise<{ sheetName: string; grid: Cell[][] }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const sheetName =
    wb.SheetNames.find((n) => /so chi tiet ban hang|ban hang/.test(foldSales(n))) || wb.SheetNames[0];
  if (!sheetName) throw new Error('File Excel không có sheet nào');
  const grid = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
    header: 1,
    raw: true,
    defval: '',
  }) as Cell[][];
  return { sheetName, grid };
}

function findHeader(rows: Cell[][]): number {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const cells = (rows[i] || []).map((c) => foldSales(text(c)));
    const hasDate = cells.some((c) => c === 'ngay');
    const hasSku = cells.some((c) => /^ma hang/.test(c));
    const hasQty = cells.some((c) => c === 'so luong' || /^so luong/.test(c));
    if (hasDate && hasSku && hasQty) return i;
  }
  return -1;
}

const colIndex = (header: Cell[], re: RegExp): number =>
  header.findIndex((c) => re.test(foldSales(text(c))));

export async function parseSalesLedgerFile(buf: ArrayBuffer, storeName: string): Promise<SalesLedgerParse> {
  const wanted = findStore(storeName)?.name ?? storeName;
  const { sheetName, grid } = await readSalesSheet(buf);
  const h = findHeader(grid);
  if (h < 0) {
    throw new Error(
      'Không nhận ra sổ bán hàng: thiếu cột «Ngày», «Mã hàng hóa» và «Số lượng». Hãy dùng file «Sổ chi tiết bán hàng».'
    );
  }
  const header = grid[h] || [];
  const iDate = colIndex(header, /^ngay$/);
  const iOrder = colIndex(header, /ma don hang/);
  const iSku = colIndex(header, /^ma hang/);
  const iTen = colIndex(header, /^ten hang/);
  const iDvt = colIndex(header, /don vi/);
  const iQty = colIndex(header, /^so luong$/);
  const iCashier = colIndex(header, /^nv thu ngan$/);
  const iChannel = colIndex(header, /^kenh ban$/);
  if (iDate < 0 || iSku < 0 || iQty < 0) {
    throw new Error('Không tìm thấy cột Ngày / Mã hàng hóa / Số lượng trong sổ bán hàng.');
  }

  const period =
    grid
      .slice(0, h)
      .map((r) => text(r?.[0]))
      .find((s) => /tu ngay/.test(foldSales(s))) || '';

  const lines: SalesLedgerLine[] = [];
  const rejected: SalesReject[] = [];
  let totalDataRows = 0;
  let otherStoreRows = 0;
  let dateMin: string | null = null;
  let dateMax: string | null = null;

  for (let i = h + 1; i < grid.length; i++) {
    const row = grid[i] || [];
    const dateRaw = row[iDate];
    const orderCode = iOrder >= 0 ? text(row[iOrder]) : '';
    const maHang = cleanCode(row[iSku]);
    const hasAny = text(dateRaw) || orderCode || maHang || text(row[iQty]);
    if (!hasAny) continue;
    totalDataRows++;

    const excelRow = i + 1;
    const date = parseSalesDate(dateRaw);
    const cashier = iCashier >= 0 ? text(row[iCashier]) : '';
    const store = storeFromSalesRow(orderCode, cashier);
    if (!store) {
      rejected.push({
        row: excelRow,
        maHang,
        orderCode,
        reason: 'Không nhận ra kho từ mã đơn hoặc thu ngân',
      });
      continue;
    }
    if (store !== wanted) {
      otherStoreRows++;
      continue;
    }
    if (!date) {
      rejected.push({ row: excelRow, maHang, orderCode, reason: 'Ngày không hợp lệ' });
      continue;
    }
    if (!maHang) {
      rejected.push({ row: excelRow, maHang, orderCode, reason: 'Thiếu mã hàng hóa' });
      continue;
    }
    const qtyRaw = row[iQty];
    const qty = typeof qtyRaw === 'number' ? qtyRaw : parseQty(qtyRaw);
    if (!Number.isFinite(qty) || qty === 0) {
      rejected.push({ row: excelRow, maHang, orderCode, reason: 'Số lượng không hợp lệ' });
      continue;
    }

    if (!dateMin || date < dateMin) dateMin = date;
    if (!dateMax || date > dateMax) dateMax = date;

    lines.push({
      row: excelRow,
      date,
      orderCode,
      maHang,
      tenHang: iTen >= 0 ? text(row[iTen]) : '',
      dvt: iDvt >= 0 ? text(row[iDvt]) : '',
      qty,
      cashier,
      channel: iChannel >= 0 ? text(row[iChannel]) : '',
      storeName: store,
      isReturn: isReturnOrder(orderCode, qty),
    });
  }

  return {
    sheetName,
    headerRow: h + 1,
    period,
    dateMin,
    dateMax,
    totalDataRows,
    storeRows: lines.length,
    otherStoreRows,
    lines,
    rejected,
  };
}

export type SalesSkuUnitQty = {
  maHang: string;
  tenHang: string;
  dvt: string;
  qty: number;
  lineCount: number;
};

/** Lọc ngày rồi cộng SL theo (mã, ĐVT). Trả hàng (SL âm) làm giảm SL bán ròng. */
export function aggregateSalesLines(
  lines: SalesLedgerLine[],
  fromDate: string,
  throughDate: string
): { included: SalesLedgerLine[]; skippedBefore: number; skippedAfter: number; bySkuUnit: SalesSkuUnitQty[] } {
  const included: SalesLedgerLine[] = [];
  let skippedBefore = 0;
  let skippedAfter = 0;
  for (const line of lines) {
    if (line.date < fromDate) {
      skippedBefore++;
      continue;
    }
    if (line.date > throughDate) {
      skippedAfter++;
      continue;
    }
    included.push(line);
  }
  const map = new Map<string, SalesSkuUnitQty>();
  for (const line of included) {
    const key = `${line.maHang}\t${foldSales(line.dvt)}`;
    const prev = map.get(key);
    if (prev) {
      prev.qty += line.qty;
      prev.lineCount += 1;
      if (!prev.tenHang && line.tenHang) prev.tenHang = line.tenHang;
    } else {
      map.set(key, {
        maHang: line.maHang,
        tenHang: line.tenHang,
        dvt: line.dvt,
        qty: line.qty,
        lineCount: 1,
      });
    }
  }
  return { included, skippedBefore, skippedAfter, bySkuUnit: [...map.values()] };
}

export const MAX_SALES_SKU_UNITS = 20000;

export function sanitizeSalesSkuUnits(input: unknown): SalesSkuUnitQty[] {
  if (!Array.isArray(input)) {
    throw Object.assign(new Error('Dữ liệu bán hàng không hợp lệ'), { code: '22023' });
  }
  if (input.length > MAX_SALES_SKU_UNITS) {
    throw Object.assign(new Error(`Sổ bán hàng quá lớn (tối đa ${MAX_SALES_SKU_UNITS} nhóm mã/ĐVT)`), {
      code: '22023',
    });
  }
  const merged = new Map<string, SalesSkuUnitQty>();
  for (const raw of input as Record<string, unknown>[]) {
    const maHang = String(raw?.maHang ?? raw?.ma_hang ?? '')
      .trim()
      .slice(0, 100);
    const dvt = String(raw?.dvt ?? '')
      .trim()
      .slice(0, 50);
    const qty = Number(raw?.qty);
    if (!maHang || !Number.isFinite(qty) || qty === 0) continue;
    const key = `${maHang}\t${foldSales(dvt)}`;
    const prev = merged.get(key);
    if (prev) prev.qty += qty;
    else {
      merged.set(key, {
        maHang,
        tenHang: String(raw?.tenHang ?? raw?.ten ?? '')
          .trim()
          .slice(0, 500),
        dvt,
        qty,
        lineCount: Number(raw?.lineCount) || 1,
      });
    }
  }
  return [...merged.values()];
}
