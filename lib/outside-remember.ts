/** Nhớ hàng ngoài danh mục đã nhập 1 lần trong cùng đợt/kho — lần quét sau chỉ hỏi số lượng. */

export type OutsideRemembered = {
  maHang: string;
  barcode: string;
  name: string;
  unit: string;
  size: string;
  price: number | null;
};

export function parseOutsidePrice(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  const raw = typeof value === 'number' ? value : Number(String(value).replace(/\s/g, '').replace(/,/g, ''));
  if (!Number.isFinite(raw) || raw < 0) return null;
  return Math.round(raw * 100) / 100;
}

export function formatOutsidePrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

export function rememberedOutsideFromRpc(data: unknown): OutsideRemembered | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  if (!row.found) return null;
  const name = String(row.name || '').trim();
  const barcode = String(row.barcode || row.maHang || '').trim();
  if (!name || !barcode) return null;
  const price = parseOutsidePrice(row.price);
  return {
    maHang: String(row.maHang || barcode).trim() || barcode,
    barcode,
    name,
    unit: String(row.unit || 'Cái').trim() || 'Cái',
    size: String(row.size || '').trim(),
    price,
  };
}
