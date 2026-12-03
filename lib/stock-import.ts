import { db } from '@/lib/supabase';
import type { AltBarcodeRow, CatalogRow, StockRow } from '@/lib/import-excel';

const PRODUCT_CHUNK = 1000;
const STOCK_CHUNK = 2000;

type CatalogResult = { products: number; altBarcodes: number };

// Ghi danh mục (dùng chung mọi kho) vào database. Không xóa sản phẩm nào không có trong file.
export async function applyCatalog(products: CatalogRow[], alt: AltBarcodeRow[]): Promise<CatalogResult> {
  const total: CatalogResult = { products: 0, altBarcodes: 0 };
  const accumulate = (data: unknown) => {
    const r = (data || {}) as Partial<CatalogResult>;
    total.products += Number(r.products || 0);
    total.altBarcodes += Number(r.altBarcodes || 0);
  };

  const altByMa = new Map<string, AltBarcodeRow[]>();
  for (const a of alt) {
    const list = altByMa.get(a.ma_hang);
    if (list) list.push(a);
    else altByMa.set(a.ma_hang, [a]);
  }
  const usedAlt = new Set<string>();

  for (let i = 0; i < products.length; i += PRODUCT_CHUNK) {
    const chunk = products.slice(i, i + PRODUCT_CHUNK);
    const chunkAlt: AltBarcodeRow[] = [];
    for (const p of chunk) {
      const list = altByMa.get(p.ma_hang);
      if (list) {
        chunkAlt.push(...list);
        usedAlt.add(p.ma_hang);
      }
    }
    const { data, error } = await db().rpc('import_catalog', { p_rows: chunk, p_alt: chunkAlt });
    if (error) throw error;
    accumulate(data);
  }

  // Mã vạch đơn vị khác của sản phẩm không nằm trong file này nhưng đã có trong database
  const leftover: AltBarcodeRow[] = [];
  for (const [ma, list] of altByMa) if (!usedAlt.has(ma)) leftover.push(...list);
  if (leftover.length > 0) {
    const { data, error } = await db().rpc('import_catalog', { p_rows: [], p_alt: leftover });
    if (error) throw error;
    accumulate(data);
  }
  return total;
}

// Ghi tồn kho của 1 kho vào đợt đang mở (replace = thay toàn bộ tồn đã có trong đợt)
export async function applyStock(sessionId: number, rows: StockRow[], replace: boolean): Promise<number> {
  let written = 0;
  for (let i = 0; i < rows.length; i += STOCK_CHUNK) {
    const { data, error } = await db().rpc('import_stock', {
      p_session_id: sessionId,
      p_rows: rows.slice(i, i + STOCK_CHUNK),
      p_replace: replace && i === 0,
    });
    if (error) throw error;
    written += Number(data || 0);
  }
  return written;
}

// Nạp tồn kho tại thời điểm chốt (không đổi stock.qty). reset = true ở lô đầu.
export async function applyCloseStock(sessionId: number, rows: StockRow[]): Promise<number> {
  let written = 0;
  for (let i = 0; i < rows.length; i += STOCK_CHUNK) {
    const { data, error } = await db().rpc('import_close_stock', {
      p_session_id: sessionId,
      p_rows: rows.slice(i, i + STOCK_CHUNK),
      p_reset: i === 0,
    });
    if (error) throw error;
    written += Number(data || 0);
  }
  return written;
}
