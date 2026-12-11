import { createClient } from '@supabase/supabase-js';
import type { ProductMeta } from '@/lib/report-enrich';

/**
 * Meta giá / nhóm từ catalog web (`public.products` trên cùng Supabase K9_donhang).
 * Schema `kiemke` không có giá — app kiểm kê dùng chung project với web bán hàng.
 */

const GROUP_LABEL: Record<string, string> = {
  THUOC: 'Thuốc',
  HANG_HOA: 'Hàng hóa',
  DICH_VU: 'Dịch vụ',
};

const INDUSTRY_LABEL: Record<string, string> = {
  TA: 'Thức ăn',
  TT: 'Thú y / thuốc thú',
  PK: 'Phụ kiện',
  VS: 'Vệ sinh',
  YT: 'Y tế',
  VT: 'Vật tư',
  DC: 'Dụng cụ',
  DV: 'Dịch vụ',
};

type WebProduct = {
  parent_sku: string | null;
  barcode: string | null;
  category_group: string | null;
  sku_industry: string | null;
  cost_price: number | string | null;
  average_cost: number | string | null;
  last_purchase_price: number | string | null;
  price: number | string | null;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let webClient: any = null;

function webDb() {
  if (webClient) return webClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Thiếu SUPABASE_URL hoặc SUPABASE_SECRET_KEY');
  webClient = createClient(url, key, {
    db: { schema: 'public' as const },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return webClient;
}

const num = (v: number | string | null | undefined): number => {
  const n = v == null || v === '' ? 0 : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Giá dùng cho cấn trừ: ưu tiên giá vốn > TB > mua gần nhất > giá bán (web đang có giá bán đầy đủ, vốn thường = 0). */
export function pickUnitPrice(p: {
  cost_price?: number | string | null;
  average_cost?: number | string | null;
  last_purchase_price?: number | string | null;
  price?: number | string | null;
}): number | null {
  for (const v of [p.cost_price, p.average_cost, p.last_purchase_price, p.price]) {
    const n = num(v);
    if (n > 0) return n;
  }
  return null;
}

export function formatNhom(categoryGroup: string | null | undefined, skuIndustry?: string | null): string {
  const g = (categoryGroup || '').trim().toUpperCase();
  const base = GROUP_LABEL[g] || (categoryGroup || '').trim();
  const ind = (skuIndustry || '').trim().toUpperCase();
  const indLabel = INDUSTRY_LABEL[ind] || ind;
  if (base && indLabel) return `${base} / ${indLabel}`;
  return base || indLabel || '';
}

async function fetchByField(field: 'parent_sku' | 'barcode', values: string[]): Promise<WebProduct[]> {
  const out: WebProduct[] = [];
  const uniq = [...new Set(values.map((v) => v.trim()).filter(Boolean))];
  const PAGE = 200;
  for (let i = 0; i < uniq.length; i += PAGE) {
    const chunk = uniq.slice(i, i + PAGE);
    const { data, error } = await webDb()
      .from('products')
      .select('parent_sku,barcode,category_group,sku_industry,cost_price,average_cost,last_purchase_price,price')
      .in(field, chunk);
    if (error) throw error;
    out.push(...((data || []) as WebProduct[]));
  }
  return out;
}

/**
 * Map theo mã hàng kiểm kê. Khớp: parent_sku = ma_hang → barcode = ma_vach → barcode = ma_hang.
 */
export async function loadWebProductMeta(
  items: { maHang: string; maVach?: string }[]
): Promise<{ meta: Record<string, ProductMeta>; stats: { matched: number; withPrice: number; withNhom: number } }> {
  const maHangs = items.map((i) => i.maHang).filter(Boolean);
  const maVachs = items.map((i) => (i.maVach || '').trim()).filter(Boolean);

  const [bySku, byBarcode] = await Promise.all([
    fetchByField('parent_sku', maHangs),
    fetchByField('barcode', [...maHangs, ...maVachs]),
  ]);

  const byParent = new Map<string, WebProduct>();
  for (const p of bySku) {
    const key = (p.parent_sku || '').trim();
    if (!key) continue;
    const prev = byParent.get(key);
    if (!prev || num(pickUnitPrice(p)) > num(pickUnitPrice(prev))) byParent.set(key, p);
  }

  const byBc = new Map<string, WebProduct>();
  for (const p of byBarcode) {
    const key = (p.barcode || '').trim();
    if (!key) continue;
    const prev = byBc.get(key);
    if (!prev || num(pickUnitPrice(p)) > num(pickUnitPrice(prev))) byBc.set(key, p);
  }

  const meta: Record<string, ProductMeta> = {};
  let matched = 0;
  let withPrice = 0;
  let withNhom = 0;

  for (const it of items) {
    const ma = it.maHang;
    if (!ma || meta[ma]) continue;
    const p =
      byParent.get(ma) ||
      (it.maVach ? byBc.get(it.maVach.trim()) : undefined) ||
      byBc.get(ma);
    if (!p) continue;
    matched++;
    const nhom = formatNhom(p.category_group, p.sku_industry);
    const giaVon = pickUnitPrice(p);
    if (giaVon != null) withPrice++;
    if (nhom) withNhom++;
    meta[ma] = {
      nhom,
      giaVon,
      categoryGroup: (p.category_group || '').trim() || null,
      skuIndustry: (p.sku_industry || '').trim() || null,
    };
  }

  return { meta, stats: { matched, withPrice, withNhom } };
}

/** Giá bán (`price`) theo mã hàng — dùng gợi ý đổi mã, không lẫn với giá vốn báo cáo. */
export async function loadWebSellPrices(
  items: { maHang: string; maVach?: string }[]
): Promise<Record<string, number | null>> {
  const maHangs = items.map((i) => i.maHang).filter(Boolean);
  const maVachs = items.map((i) => (i.maVach || '').trim()).filter(Boolean);

  const [bySku, byBarcode] = await Promise.all([
    fetchByField('parent_sku', maHangs),
    fetchByField('barcode', [...maHangs, ...maVachs]),
  ]);

  const sellOf = (p: WebProduct): number => num(p.price);

  const byParent = new Map<string, WebProduct>();
  for (const p of bySku) {
    const key = (p.parent_sku || '').trim();
    if (!key) continue;
    const prev = byParent.get(key);
    if (!prev || sellOf(p) > sellOf(prev)) byParent.set(key, p);
  }

  const byBc = new Map<string, WebProduct>();
  for (const p of byBarcode) {
    const key = (p.barcode || '').trim();
    if (!key) continue;
    const prev = byBc.get(key);
    if (!prev || sellOf(p) > sellOf(prev)) byBc.set(key, p);
  }

  const out: Record<string, number | null> = {};
  for (const it of items) {
    const ma = it.maHang;
    if (!ma || ma in out) continue;
    const p =
      byParent.get(ma) ||
      (it.maVach ? byBc.get(it.maVach.trim()) : undefined) ||
      byBc.get(ma);
    if (!p) {
      out[ma] = null;
      continue;
    }
    const n = sellOf(p);
    out[ma] = n > 0 ? n : null;
  }
  return out;
}
