import * as XLSX from 'xlsx';
import { db } from './supabase';
import { resolveReportSession } from './session';
import { Q7_COUNT_STORE } from './q7-discrepancy';
import {
  Q7_MEDICINE_RULE,
  bookBalancesFromLichSu,
  buildQ7MedicineComparison,
  catalogFromDanhSach,
  type CountLine,
  type MedicineCompareRow,
} from './q7-outside-medicine';

const SHEET_ID = process.env.WAREHOUSE_SHEET_ID || '11brZL1IUEHmrn_zuyZ0_id9H7W4i8IzH5or-VtEcfl8';
const PAGE = 1000;

type SheetCache = {
  at: number;
  catalogRows: string[][];
  lichSuRows: string[][];
};

let sheetCache: SheetCache | null = null;
const SHEET_TTL_MS = 60_000;

function sheetRows(workbook: XLSX.WorkBook, name: string): string[][] {
  const sheet = workbook.Sheets[name];
  if (!sheet) throw new Error(`File kho không có sheet ${name}`);
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as unknown[][];
  return rows.map((row) => row.map((cell) => String(cell ?? '')));
}

async function loadWarehouseSheets(): Promise<SheetCache> {
  if (sheetCache && Date.now() - sheetCache.at < SHEET_TTL_MS) return sheetCache;
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=xlsx`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Không tải được file kho (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const workbook = XLSX.read(buf, { type: 'buffer' });
  sheetCache = {
    at: Date.now(),
    catalogRows: sheetRows(workbook, 'DanhSach'),
    lichSuRows: sheetRows(workbook, 'LichSu'),
  };
  return sheetCache;
}

async function loadQ7Counts(sessionId: number): Promise<CountLine[]> {
  const rows: CountLine[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from('counts')
      .select('ma_hang,ma_vach,ten,dvt,location,count_qty,is_outside')
      .eq('session_id', sessionId)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as {
      ma_hang: string | null;
      ma_vach: string | null;
      ten: string | null;
      dvt: string | null;
      location: string | null;
      count_qty: number | string | null;
      is_outside: boolean | null;
    }[];
    for (const row of page) {
      rows.push({
        outside: Boolean(row.is_outside),
        code: String(row.ma_hang || ''),
        barcode: String(row.ma_vach || ''),
        name: String(row.ten || ''),
        unit: String(row.dvt || ''),
        location: String(row.location || ''),
        qty: Number(row.count_qty) || 0,
      });
    }
    if (page.length < PAGE) break;
  }
  return rows;
}

export type Q7MedicineComparePayload = {
  rule: string;
  store: string;
  sessionId: number;
  sessionStatus: string;
  generatedAt: string;
  bookSource: string;
  rows: MedicineCompareRow[];
};

export async function loadQ7MedicineComparison(): Promise<Q7MedicineComparePayload> {
  const session = await resolveReportSession(Q7_COUNT_STORE.name, null);
  if (!session) throw new Error('Kho Q7 chưa có đợt kiểm kê');
  const [counts, sheets] = await Promise.all([loadQ7Counts(session.id), loadWarehouseSheets()]);
  const catalog = catalogFromDanhSach(sheets.catalogRows);
  const book = bookBalancesFromLichSu(sheets.lichSuRows);
  return {
    rule: Q7_MEDICINE_RULE,
    store: Q7_COUNT_STORE.name,
    sessionId: session.id,
    sessionStatus: session.status,
    generatedAt: new Date().toISOString(),
    bookSource: 'Tồn phần mềm = cộng nhập xuất sheet LichSu của file kho. Kho 269A và Kho Công Ty.',
    rows: buildQ7MedicineComparison({ counts, catalog, book }),
  };
}
