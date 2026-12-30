import type { CatalogPrice } from '@/lib/q7-followup';
import { misaGiaVonMap } from '@/lib/misa-purchase-prices';

export type PurchasePriceSource = 'last_purchase' | 'cost' | 'average' | 'misa_gia_von' | null;

export type PurchasePriceResult = {
  unitPrice: number | null;
  hasPrice: boolean;
  source: PurchasePriceSource;
};

function catalogRow(catalog: Map<string, CatalogPrice>, maHang: string): CatalogPrice | undefined {
  const ma = maHang.trim();
  return (
    catalog.get(ma) ||
    catalog.get(ma.toUpperCase()) ||
    catalog.get(ma.toLowerCase())
  );
}

/**
 * Giá nhập cho báo cáo tổng hợp: last_purchase → cost_price → average_cost trên `public.products`,
 * sau đó Giá vốn từ file nhập khẩu MISA. Không dùng giá bán.
 */
export function purchaseUnitPrice(
  catalog: Map<string, CatalogPrice>,
  maHang: string
): PurchasePriceResult {
  const row = catalogRow(catalog, maHang);
  const lp = row?.lastPurchasePrice;
  if (lp != null && Number.isFinite(lp) && lp > 0) {
    return { unitPrice: lp, hasPrice: true, source: 'last_purchase' };
  }
  const cost = row?.costPrice;
  if (cost != null && Number.isFinite(cost) && cost > 0) {
    return { unitPrice: cost, hasPrice: true, source: 'cost' };
  }
  const avg = row?.averageCost;
  if (avg != null && Number.isFinite(avg) && avg > 0) {
    return { unitPrice: avg, hasPrice: true, source: 'average' };
  }

  const misa = misaGiaVonMap();
  const ma = maHang.trim();
  const fromMisa =
    misa.get(ma) ?? misa.get(ma.toUpperCase()) ?? misa.get(ma.toLowerCase());
  if (fromMisa != null && fromMisa > 0) {
    return { unitPrice: fromMisa, hasPrice: true, source: 'misa_gia_von' };
  }

  return { unitPrice: null, hasPrice: false, source: null };
}