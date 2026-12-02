import { getGoogleSheets } from '@/lib/google';
import { db } from '@/lib/supabase';
import { parseQty } from '@/lib/qty';

const CHUNK = 1000;
const quote = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`;

const cleanBarcode = (v: unknown) => {
  let s = String(v ?? '').trim();
  if (s.endsWith('.0')) s = s.slice(0, -2);
  return s;
};

async function upsertChunks(table: string, rows: Record<string, unknown>[], onConflict: string) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await db().from(table).upsert(rows.slice(i, i + CHUNK), { onConflict });
    if (error) throw error;
  }
}

// Đọc Google Sheets ngay lúc này và chụp tồn kho của ĐÚNG 1 kho vào đợt kiểm kê.
// - Danh mục hàng (dùng chung mọi kho) được cập nhật.
// - Tồn kho chỉ ghi vào đợt này; các đợt/kho khác (kể cả đã chốt) không bị đụng tới.
export async function loadStockSnapshot(storeName: string, sessionId: number) {
  const spreadsheetId = process.env.SPREADSHEET_ID || process.env.GOOGLE_SHEET_ID;
  if (!spreadsheetId) throw new Error('Thiếu SPREADSHEET_ID để đọc Google Sheets');

  const sheets = await getGoogleSheets();
  const batch = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: [`${quote('danhmuc')}!A:I`, `${quote('TỔNG HỢP TỒN KHO')}!A:H`],
  });
  const danhMuc = batch.data.valueRanges?.[0]?.values || [];
  const tonKho = batch.data.valueRanges?.[1]?.values || [];
  const stamp = new Date().toISOString();

  const products = new Map<string, { ma_hang: string; ma_vach: string; ten: string; dvt: string; synced_at: string }>();
  for (let i = 1; i < danhMuc.length; i++) {
    const row = danhMuc[i] || [];
    const maHang = String(row[0] ?? '').trim();
    if (!maHang) continue;
    products.set(maHang, {
      ma_hang: maHang,
      ma_vach: cleanBarcode(row[2]),
      ten: String(row[6] ?? '').trim(),
      dvt: String(row[8] ?? '').trim() || '-',
      synced_at: stamp,
    });
  }

  const wanted = storeName.trim().toLowerCase();
  const stock = new Map<string, { session_id: number; ma_hang: string; qty: number; ten: string; dvt: string; ma_vach: string; synced_at: string }>();
  for (let i = 1; i < tonKho.length; i++) {
    const row = tonKho[i] || [];
    if (String(row[0] ?? '').trim().toLowerCase() !== wanted) continue;
    const maHang = String(row[1] ?? '').trim();
    if (!maHang) continue;
    const qty = parseQty(row[7]);
    const existing = stock.get(maHang);
    if (existing) {
      existing.qty += qty;
    } else {
      const p = products.get(maHang);
      stock.set(maHang, {
        session_id: sessionId,
        ma_hang: maHang,
        qty,
        ten: p?.ten || '',
        dvt: p?.dvt || '-',
        ma_vach: p?.ma_vach || '',
        synced_at: stamp,
      });
    }
  }

  if (products.size === 0) throw new Error('Sheet danhmuc đang trống, đã hủy để không làm mất danh mục.');
  if (stock.size === 0) {
    throw new Error(`Sheet "TỔNG HỢP TỒN KHO" không có dòng tồn nào cho "${storeName}". Kiểm tra tên kho và dữ liệu tồn.`);
  }

  await upsertChunks('products', [...products.values()], 'ma_hang');
  await upsertChunks('stock', [...stock.values()], 'session_id,ma_hang');

  const pruneStock = await db().rpc('prune_stock', { p_session_id: sessionId, p_before: stamp });
  if (pruneStock.error) throw pruneStock.error;
  const pruneProducts = await db().rpc('prune_products', { p_before: stamp });
  if (pruneProducts.error) throw pruneProducts.error;

  return { products: products.size, stockItems: stock.size, takenAt: stamp };
}
