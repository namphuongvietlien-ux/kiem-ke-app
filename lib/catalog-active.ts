import { db } from '@/lib/supabase';
import { STATUS_STOPPED, STATUS_TRACKING, productListStatus } from '@/lib/product-list-status';

/**
 * Mã được quét / tìm / gõ để kiểm kê.
 * Nguồn trạng thái: cột "Trạng thái" của "Danh sách hàng hóa", khớp "Mã hàng hóa"
 * (`lib/product-list-status.json`, lấy từ file đã đối chiếu).
 * Chỉ "Đang theo dõi" được chọn. "Ngừng theo dõi" bị chặn dù `kiemke.products.tracked` còn true.
 * Mã không có trong file đó giữ cờ `tracked` (`tracked = false` = Ngừng theo dõi).
 * Không dùng `public.products.is_active` làm cổng: mã vắng mặt trên file không bị chặn chỉ vì web đã ẩn.
 * Không ghi `tracked`, không ghi `is_active`, không xóa dòng kiểm kê / báo cáo cũ.
 * App chưa có form nạp file này. Sau khi deploy, nguồn bền là bản trạng thái đi kèm app;
 * file danh sách sau cần thay bản này. `tracked` vẫn là cờ cho mã không có trên file.
 */

export function catalogCodeKey(code: string): string {
  return String(code || '').trim().toUpperCase();
}

export function isCatalogPickable(tracked: boolean, listStatus: string | null): boolean {
  if (!tracked) return false;
  if (listStatus === STATUS_STOPPED) return false;
  if (listStatus && listStatus !== STATUS_TRACKING) return false;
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

function codeVariants(codes: string[]): string[] {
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

async function loadCatalogRowsByCodes(codes: string[]): Promise<CatalogRow[]> {
  const uniq = codeVariants(codes);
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

function rowPickable(row: CatalogRow): boolean {
  return isCatalogPickable(row.tracked !== false, productListStatus(row.ma_hang));
}

/** Cổng trạng thái trên file, không hỏi lại DB. Dùng khi RPC đã lọc `tracked`. */
export function catalogListBlock(
  maHang: string,
  ten?: string | null
): { maHang: string; message: string } | null {
  const code = String(maHang || '').trim();
  if (!code) return null;
  if (isCatalogPickable(true, productListStatus(code))) return null;
  return { maHang: code, message: stoppedCatalogMessage(code, ten) };
}

export function filterPickableByListStatus(maHangs: string[]): Set<string> {
  const allowed = new Set<string>();
  for (const raw of maHangs) {
    const code = String(raw || '').trim();
    if (!code) continue;
    if (isCatalogPickable(true, productListStatus(code))) allowed.add(catalogCodeKey(code));
  }
  return allowed;
}

export async function filterPickableMaHang(maHangs: string[]): Promise<Set<string>> {
  const uniq = [...new Set(maHangs.map((c) => String(c || '').trim()).filter(Boolean))];
  const allowed = new Set<string>();
  if (!uniq.length) return allowed;

  const catalog = await loadCatalogRowsByCodes(uniq);
  const byKey = new Map<string, CatalogRow>();
  for (const row of catalog) byKey.set(catalogCodeKey(row.ma_hang), row);

  for (const code of uniq) {
    const key = catalogCodeKey(code);
    const row = byKey.get(key);
    if (!row) {
      // Hàng ngoài danh mục: chỉ chặn khi file trạng thái ghi Ngừng theo dõi.
      if (isCatalogPickable(true, productListStatus(code))) allowed.add(key);
      continue;
    }
    if (rowPickable(row)) allowed.add(key);
  }
  return allowed;
}

export async function catalogEntryBlock(
  codes: string[]
): Promise<{ maHang: string; message: string } | null> {
  const uniq = [...new Set(codes.map((c) => String(c || '').trim()).filter(Boolean))];
  if (!uniq.length) return null;

  const catalog = await loadCatalogRowsByCodes(uniq);

  for (const row of catalog) {
    if (!rowPickable(row)) {
      return { maHang: row.ma_hang, message: stoppedCatalogMessage(row.ma_hang, row.ten) };
    }
  }

  for (const code of uniq) {
    if (productListStatus(code) === STATUS_STOPPED) {
      const row = catalog.find((r) => catalogCodeKey(r.ma_hang) === catalogCodeKey(code));
      return { maHang: row?.ma_hang || code, message: stoppedCatalogMessage(row?.ma_hang || code, row?.ten) };
    }
  }
  return null;
}
