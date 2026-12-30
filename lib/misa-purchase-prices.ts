import misaSnapshot from '@/data/purchase-price-misa.json';

type MisaFile = {
  prices: Record<string, { price: number; sourceFile?: string } | number>;
  source: string;
  sourceFiles: string[];
  skuCount: number;
};

const file = misaSnapshot as MisaFile;

let cache: Map<string, number> | null = null;

/** Giá vốn từ file nhập khẩu MISA/eShop — không phải giá bán. */
export function misaGiaVonMap(): Map<string, number> {
  if (cache) return cache;
  cache = new Map();
  for (const [key, raw] of Object.entries(file.prices)) {
    const price = typeof raw === 'number' ? raw : Number(raw?.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const k = key.trim();
    cache.set(k, price);
    cache.set(k.toUpperCase(), price);
    cache.set(k.toLowerCase(), price);
  }
  return cache;
}

export function misaPurchaseMeta() {
  return {
    source: file.source,
    sourceFiles: file.sourceFiles,
    skuCount: file.skuCount,
  };
}