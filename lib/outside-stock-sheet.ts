import { outsideSlugCode, foldKey, mapWarehouseSheetStore } from '@/lib/warehouse-sheet';
import type { CatalogRow, StockRow } from '@/lib/import-excel';
import { applyCatalog, applyStock } from '@/lib/stock-import';
import { db } from '@/lib/supabase';

const SHEET_ID = process.env.WAREHOUSE_SHEET_ID || '11brZL1IUEHmrn_zuyZ0_id9H7W4i8IzH5or-VtEcfl8';
const GID_DANH = 0;
const GID_LICH = 1561232464;

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (q) {
      if (c === '"' && n === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && n === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function looksProductCode(code: string): boolean {
  const c = String(code || '').trim();
  if (!c || c === '#N/A') return false;
  if (/^(SP|TH|VM|HH|VT|MD|NP)\d+/i.test(c)) return true;
  if (/^[A-ZĐ]{1,8}\d{2,}$/i.test(c)) return true;
  if (/^\d{6,}$/.test(c)) return true;
  return false;
}

async function fetchCsv(gid: number): Promise<string[][]> {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`;
  const res = await fetch(url, { next: { revalidate: 0 } });
  if (!res.ok) throw new Error(`Không tải được Google Sheet (gid=${gid}, HTTP ${res.status})`);
  return parseCSV(await res.text());
}

export type OutsideStockBundle = {
  outCatalog: CatalogRow[];
  outStock: StockRow[];
  /** Tồn LichSu map được vào mã trong DM (cộng thêm khi merge) */
  inDelta: StockRow[];
};

/** Tính tồn từ sheet DanhSach + LichSu cho 1 kho. */
export async function loadOutsideStockFromSheet(storeName: string): Promise<OutsideStockBundle> {
  const [danh, lich] = await Promise.all([fetchCsv(GID_DANH), fetchCsv(GID_LICH)]);

  const inByFold = new Map<string, { ma_hang: string; ten: string }>();
  const inByCode = new Map<string, { ma_hang: string; ten: string }>();
  for (let i = 1; i < danh.length; i++) {
    const code = String(danh[i][0] || '').trim();
    const ten = String(danh[i][1] || '').trim();
    if (!code || !ten) continue;
    inByCode.set(code.toLowerCase(), { ma_hang: code, ten });
    const f = foldKey(ten);
    if (f) inByFold.set(f, { ma_hang: code, ten });
  }

  // Cũng nhận mã đang có trong DB (DanhSach sheet có thể thiếu)
  const { data: dbIns } = await db()
    .from('products')
    .select('ma_hang, ten')
    .eq('tracked', true)
    .eq('catalog_kind', 'in')
    .limit(20000);
  for (const p of dbIns || []) {
    const code = String(p.ma_hang || '').trim();
    const ten = String(p.ten || '').trim();
    if (!code) continue;
    if (!inByCode.has(code.toLowerCase())) inByCode.set(code.toLowerCase(), { ma_hang: code, ten });
    const f = foldKey(ten);
    if (f && !inByFold.has(f)) inByFold.set(f, { ma_hang: code, ten });
  }

  type Acc = { ma_hang: string; ten: string; dvt: string; qty: number; kind: 'in' | 'out' };
  const map = new Map<string, Acc>();

  const cStore = 1;
  const cLoai = 2;
  const cCode = 3;
  const cName = 4;
  const cDvt = 5;
  const cQty = 6;

  for (let i = 1; i < lich.length; i++) {
    const row = lich[i] || [];
    const store = mapWarehouseSheetStore(String(row[cStore] || ''));
    if (!store || store !== storeName) continue;

    const loai = foldKey(row[cLoai]);
    const rawCode = String(row[cCode] || '').trim();
    const rawName = String(row[cName] || '').trim();
    const dvt = String(row[cDvt] || '').trim() || '-';
    let qty = Number(String(row[cQty] || '').replace(/,/g, '').trim());
    if (!Number.isFinite(qty) || qty === 0) continue;
    if (loai.includes('xuat')) {
      if (qty > 0) qty = -qty;
    } else if (loai.includes('nhap')) {
      if (qty < 0) qty = Math.abs(qty);
    }

    let matched: { ma_hang: string; ten: string } | null = null;
    if (looksProductCode(rawCode) && inByCode.has(rawCode.toLowerCase())) {
      matched = inByCode.get(rawCode.toLowerCase()) || null;
    } else if (rawName) {
      const f = foldKey(rawName);
      if (f && inByFold.has(f)) matched = inByFold.get(f) || null;
    }

    if (matched) {
      const prev = map.get(matched.ma_hang) || {
        ma_hang: matched.ma_hang,
        ten: matched.ten,
        dvt: '-',
        qty: 0,
        kind: 'in' as const,
      };
      prev.qty += qty;
      prev.kind = 'in';
      map.set(matched.ma_hang, prev);
    } else if (rawName) {
      const ma = looksProductCode(rawCode) ? rawCode : outsideSlugCode(rawName);
      // Nếu mã đã là hàng trong DM trên DB → vẫn coi là in delta
      if (inByCode.has(ma.toLowerCase())) {
        const hit = inByCode.get(ma.toLowerCase())!;
        const prev = map.get(hit.ma_hang) || {
          ma_hang: hit.ma_hang,
          ten: hit.ten,
          dvt: '-',
          qty: 0,
          kind: 'in' as const,
        };
        prev.qty += qty;
        map.set(hit.ma_hang, prev);
      } else {
        const prev = map.get(ma) || {
          ma_hang: ma,
          ten: rawName,
          dvt: dvt === '-' ? 'Cái' : dvt,
          qty: 0,
          kind: 'out' as const,
        };
        prev.qty += qty;
        prev.ten = rawName;
        if (dvt && dvt !== '-') prev.dvt = dvt;
        prev.kind = 'out';
        map.set(ma, prev);
      }
    }
  }

  const rows = [...map.values()].filter((r) => r.qty !== 0);
  const outRows = rows.filter((r) => r.kind === 'out');
  const inDelta = rows.filter((r) => r.kind === 'in');

  return {
    outCatalog: outRows.map((r) => ({
      ma_hang: r.ma_hang,
      ma_vach: '',
      ten: r.ten,
      dvt: r.dvt || 'Cái',
      catalog_kind: 'out' as const,
    })),
    outStock: outRows.map((r) => ({ ma_hang: r.ma_hang, ten: r.ten, dvt: r.dvt || 'Cái', qty: r.qty })),
    inDelta: inDelta.map((r) => ({ ma_hang: r.ma_hang, ten: r.ten, dvt: r.dvt || '-', qty: r.qty })),
  };
}

/**
 * Sau khi nạp Excel tồn: thêm/cập nhật tồn ngoài DM từ Google Sheet LichSu,
 * cộng delta LichSu vào mã trong DM (không xóa tồn Excel).
 */
export async function mergeOutsideStockIntoSession(
  storeName: string,
  sessionId: number
): Promise<{ outProducts: number; outStock: number; inDelta: number }> {
  const bundle = await loadOutsideStockFromSheet(storeName);

  if (bundle.outCatalog.length) {
    await applyCatalog(bundle.outCatalog, []);
  }

  const stockRows: StockRow[] = [...bundle.outStock];

  for (const d of bundle.inDelta) {
    const { data: cur } = await db()
      .from('stock')
      .select('qty, ten, dvt')
      .eq('session_id', sessionId)
      .eq('ma_hang', d.ma_hang)
      .maybeSingle();
    if (cur) {
      stockRows.push({
        ma_hang: d.ma_hang,
        ten: String(cur.ten || d.ten),
        dvt: String(cur.dvt || d.dvt || '-'),
        qty: Number(cur.qty || 0) + Number(d.qty || 0),
      });
    } else {
      stockRows.push(d);
    }
  }

  let written = 0;
  if (stockRows.length) {
    written = await applyStock(sessionId, stockRows, false);
  }

  return {
    outProducts: bundle.outCatalog.length,
    outStock: written ? bundle.outStock.length : 0,
    inDelta: bundle.inDelta.length,
  };
}
