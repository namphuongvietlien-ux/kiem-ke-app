import nhomMap from '@/data/nhom-map.json';

const NHOM = nhomMap as Record<string, string>;

const NHOM_VAT_TU = new Set(
  Object.entries(NHOM)
    .filter(([, label]) => label === 'Vật tư')
    .map(([code]) => code.trim().toUpperCase())
);

/**
 * Vật tư y tế không điều chuyển Q7 ↔ chi nhánh.
 * Nhận diện khi một trong các điều sau đúng:
 * - `public.products.sku_industry` = `VT` (nhãn Vật tư)
 * - mã bắt đầu bằng `HVT` hoặc `VTYT`
 * - mã có trong `data/nhom-map.json` với nhãn `Vật tư`
 * Thuốc `THUOC` / ngành `YT` không bị coi là vật tư chỉ vì thuộc nhóm thuốc.
 */
export const MEDICAL_SUPPLY_RULE =
  'Vật tư y tế: sku_industry = VT, hoặc mã bắt đầu HVT / VTYT, hoặc mã trong data/nhom-map.json nhãn Vật tư. ' +
  'Không xếp mọi mã thuốc THUOC hoặc ngành YT vào vật tư. ' +
  'Các mã này không vào phương án điều chuyển hai chiều. Chênh lệch kiểm kê của chúng đề xuất điều chỉnh tồn trên MISA, vì phần lớn dùng trong phẫu thuật / điều trị và không ra đơn bán.';

export function isMedicalSupply(maHang: string, skuIndustry?: string | null): boolean {
  const code = String(maHang || '').trim().toUpperCase();
  if (!code) return false;
  if (String(skuIndustry || '').trim().toUpperCase() === 'VT') return true;
  if (code.startsWith('HVT') || code.startsWith('VTYT')) return true;
  return NHOM_VAT_TU.has(code);
}
