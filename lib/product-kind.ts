/**
 * Phân loại thuốc/vật tư vs hàng hóa — dùng chung mọi trang báo cáo.
 * Nguồn ưu tiên: public.products.category_group / sku_industry;
 * fallback: nhãn nhóm (formatNhom hoặc data/nhom-map.json).
 */

export type ProductKindScope = 'all' | 'thuoc_vattu' | 'hang_hoa';

/** Bucket thực tế của 1 mã (không gồm "all"). */
export type ProductKindBucket = 'thuoc_vattu' | 'hang_hoa' | 'other';

export const PRODUCT_KIND_SCOPE_LABEL: Record<ProductKindScope, string> = {
  all: 'Tất cả loại',
  thuoc_vattu: 'Thuốc / vật tư',
  hang_hoa: 'Hàng hóa',
};

export const PRODUCT_KIND_BUCKET_LABEL: Record<ProductKindBucket, string> = {
  thuoc_vattu: 'Thuốc / vật tư',
  hang_hoa: 'Hàng hóa',
  other: 'Khác / chưa phân',
};

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd');
}

/**
 * Gán bucket từ meta web + nhãn nhóm đã enrich.
 * - THUOC / ngành VT → thuốc/vật tư
 * - HANG_HOA → hàng hóa (trừ ngành VT)
 * - Nhãn fallback: Thuốc, Vật tư, Vitamin/TPCN ↔ thuốc/vật tư; Hàng hóa ↔ hàng hóa
 */
export function classifyProductKind(opts: {
  categoryGroup?: string | null;
  skuIndustry?: string | null;
  nhom?: string | null;
}): ProductKindBucket {
  const g = (opts.categoryGroup || '').trim().toUpperCase();
  const ind = (opts.skuIndustry || '').trim().toUpperCase();
  const nhomRaw = (opts.nhom || '').trim();
  const nhom = fold(nhomRaw);

  // Vật tư theo ngành luôn gom với thuốc/vật tư
  if (ind === 'VT') return 'thuoc_vattu';

  if (g === 'THUOC') return 'thuoc_vattu';
  if (g === 'HANG_HOA') return 'hang_hoa';
  if (g === 'DICH_VU') return 'other';

  if (
    /(^|\/|\s)thuoc\b/.test(nhom) ||
    nhom.includes('vat tu') ||
    nhom.includes('vitamin') ||
    nhom.includes('tpcn') ||
    nhom.includes('thu y') ||
    /\by te\b/.test(nhom)
  ) {
    return 'thuoc_vattu';
  }

  if (
    nhom.includes('hang hoa') ||
    nhom.includes('phu kien') ||
    nhom.includes('thuc an') ||
    nhom.includes('ve sinh') ||
    nhom.includes('dung cu')
  ) {
    return 'hang_hoa';
  }

  if (nhomRaw.startsWith('Thuốc') || nhomRaw.startsWith('Vật tư')) return 'thuoc_vattu';
  if (nhomRaw.startsWith('Hàng hóa')) return 'hang_hoa';

  return 'other';
}

export function filterByProductKind<T extends { productKind?: ProductKindBucket; nhom?: string }>(
  rows: T[],
  scope: ProductKindScope,
  opts?: {
    categoryGroupOf?: (row: T) => string | null | undefined;
    skuIndustryOf?: (row: T) => string | null | undefined;
  }
): T[] {
  if (scope === 'all') return rows;
  return rows.filter((r) => {
    const bucket =
      r.productKind ||
      classifyProductKind({
        categoryGroup: opts?.categoryGroupOf?.(r),
        skuIndustry: opts?.skuIndustryOf?.(r),
        nhom: r.nhom,
      });
    return bucket === scope;
  });
}

export function productKindScopeCounts(
  rows: { productKind?: ProductKindBucket; nhom?: string }[]
): Record<ProductKindScope, number> {
  let thuoc = 0;
  let hang = 0;
  let other = 0;
  for (const r of rows) {
    const b = r.productKind || classifyProductKind({ nhom: r.nhom });
    if (b === 'thuoc_vattu') thuoc++;
    else if (b === 'hang_hoa') hang++;
    else other++;
  }
  return {
    all: rows.length,
    thuoc_vattu: thuoc,
    hang_hoa: hang,
  };
}

export function productKindBadge(bucket: ProductKindBucket): { label: string; className: string } {
  if (bucket === 'thuoc_vattu') return { label: 'Thuốc/VT', className: 'bg-info text-dark' };
  if (bucket === 'hang_hoa') return { label: 'Hàng hóa', className: 'bg-primary' };
  return { label: 'Khác', className: 'bg-secondary' };
}
