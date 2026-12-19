import { createClient } from '@supabase/supabase-js';
import { db } from '@/lib/supabase';

/**
 * Mã được quét / tìm / gõ để kiểm kê.
 * Nguồn trạng thái: `public.products.is_active` trên cùng Supabase với app đơn hàng.
 * `is_active = false` tương ứng mã app đơn đã ẩn khỏi danh mục.
 * Không có dòng web khớp `slug` thì giữ cờ `kiemke.products.tracked`
 * (`tracked = false` = Ngừng theo dõi).
 * Không ghi đè `is_active` và không xóa dòng kiểm kê / báo cáo cũ.
 */

export function catalogCodeKey(code: string): string {
  return String(code || '').trim().toUpperCase();
}

export function isCatalogPickable(tracked: boolean, webActive: boolean | null): boolean {
  if (!tracked) return false;
  if (webActive === false) return false;
  return true;
}

export function stoppedCatalogMessage(maHang: string, ten?: string | null): string {
  const code = String(maHang || '').trim();
  const name = String(ten || '').trim();
  return name ? `Mã ngừng theo dõi — không kiểm kê: ${name}` : `Mã ngừng theo dõi — không kiểm kê: ${code}`;
}

type CatalogRow = {
  ma_hang: string;
  ten: string | null;
  ma_vach: string | null;
  tracked: boolean;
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

function slugVariants(codes: string[]): string[] {
  const out = new Set<string>();
  for (const code of codes) {
    const trimmed = String(code || '').trim();
    if (!trimmed) continue;
    out.add(trimmed);
    out.add(trimmed.toUpperCase());
    out.add(trimmed.toLowerCase());
  }
  return [...out];
}

/** `is_active` theo slug. Không có khóa = không khớp danh mục web. */
export async function loadWebActiveBySlug(codes: string[]): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>();
  const variants = slugVariants(codes);
  const PAGE = 200;
  for (let i = 0; i < variants.length; i += PAGE) {
    const chunk = variants.slice(i, i + PAGE);
    const { data, error } = await webDb().from('products').select('slug, is_active').in('slug', chunk);
    if (error) throw error;
    for (const row of (data || []) as { slug: string | null; is_active: boolean | null }[]) {
      const key = catalogCodeKey(row.slug || '');
      if (!key) continue;
      const active = row.is_active !== false;
      const prev = map.get(key);
      // Cùng slug khác hoa thường: chỉ coi là đang theo dõi khi mọi dòng khớp đều active.
      map.set(key, prev === false ? false : active);
    }
  }
  return map;
}

async function loadCatalogRowsByCodes(codes: string[]): Promise<CatalogRow[]> {
  const uniq = slugVariants(codes);
  if (!uniq.length) return [];
  const rows: CatalogRow[] = [];
  const PAGE = 200;
  for (let i = 0; i < uniq.length; i += PAGE) {
    const chunk = uniq.slice(i, i + PAGE);
    const byMa = await db().from('products').select('ma_hang, ten, ma_vach, tracked').in('ma_hang', chunk);
    if (byMa.error) throw byMa.error;
    rows.push(...((byMa.data || []) as CatalogRow[]));
    const byBarcode = await db().from('products').select('ma_hang, ten, ma_vach, tracked').in('ma_vach', chunk);
    if (byBarcode.error) throw byBarcode.error;
    rows.push(...((byBarcode.data || []) as CatalogRow[]));
  }
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = catalogCodeKey(row.ma_hang);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function filterPickableMaHang(maHangs: string[]): Promise<Set<string>> {
  const uniq = [...new Set(maHangs.map((c) => String(c || '').trim()).filter(Boolean))];
  const allowed = new Set<string>();
  if (!uniq.length) return allowed;

  const catalog = await loadCatalogRowsByCodes(uniq);
  const trackedByKey = new Map<string, boolean>();
  for (const row of catalog) trackedByKey.set(catalogCodeKey(row.ma_hang), row.tracked !== false);

  const web = await loadWebActiveBySlug(uniq);
  for (const code of uniq) {
    const key = catalogCodeKey(code);
    const tracked = trackedByKey.has(key) ? Boolean(trackedByKey.get(key)) : true;
    const webActive = web.has(key) ? Boolean(web.get(key)) : null;
    // Mã chưa có trong danh mục kiểm kê (hàng ngoài) vẫn bị chặn nếu web đã ẩn slug đó.
    if (!trackedByKey.has(key)) {
      if (webActive !== false) allowed.add(key);
      continue;
    }
    if (isCatalogPickable(tracked, webActive)) allowed.add(key);
  }
  return allowed;
}

export async function catalogEntryBlock(
  codes: string[]
): Promise<{ maHang: string; message: string } | null> {
  const uniq = [...new Set(codes.map((c) => String(c || '').trim()).filter(Boolean))];
  if (!uniq.length) return null;

  const catalog = await loadCatalogRowsByCodes(uniq);
  const web = await loadWebActiveBySlug([...uniq, ...catalog.map((r) => r.ma_hang)]);

  for (const row of catalog) {
    const key = catalogCodeKey(row.ma_hang);
    const webActive = web.has(key) ? Boolean(web.get(key)) : null;
    if (!isCatalogPickable(row.tracked !== false, webActive)) {
      return { maHang: row.ma_hang, message: stoppedCatalogMessage(row.ma_hang, row.ten) };
    }
  }

  for (const code of uniq) {
    const key = catalogCodeKey(code);
    if (web.get(key) === false) {
      const row = catalog.find((r) => catalogCodeKey(r.ma_hang) === key);
      return { maHang: row?.ma_hang || code, message: stoppedCatalogMessage(row?.ma_hang || code, row?.ten) };
    }
  }
  return null;
}
