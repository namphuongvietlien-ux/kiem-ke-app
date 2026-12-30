import type { CatalogPrice } from '@/lib/q7-followup';

/** Giá nhập (last_purchase_price) — không thay bằng giá bán khi thiếu. */
export function purchaseUnitPrice(
  catalog: Map<string, CatalogPrice>,
  maHang: string
): { unitPrice: number | null; hasPrice: boolean } {
  const ma = maHang.trim();
  const row =
    catalog.get(ma) ||
    catalog.get(ma.toUpperCase()) ||
    catalog.get(ma.toLowerCase());
  const n = row?.lastPurchasePrice;
  if (n != null && Number.isFinite(n) && n > 0) return { unitPrice: n, hasPrice: true };
  return { unitPrice: null, hasPrice: false };
}