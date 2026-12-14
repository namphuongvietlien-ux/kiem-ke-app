import * as XLSX from 'xlsx';
import type { ExportReportRow } from '@/lib/export-report';
import { classifyProductKind, type ProductKindBucket } from '@/lib/product-kind';

export type ProductMeta = {
  nhom: string;
  giaVon: number | null;
  /** Raw web `category_group` (THUOC / HANG_HOA / …) nếu có */
  categoryGroup?: string | null;
  /** Raw web `sku_industry` (VT / TT / …) nếu có */
  skuIndustry?: string | null;
};

export type EnrichedReportRow = ExportReportRow & {
  nhom: string;
  giaVon: number | null;
  giaTriLech: number | null;
  categoryGroup: string | null;
  skuIndustry: string | null;
  productKind: ProductKindBucket;
  /** Từ import NXTK — không đưa vào biên bản mẫu K9. */
  nghiVan?: string;
};

const UNGROUPED = 'Chưa phân nhóm';

const cell = (v: unknown): string => String(v ?? '').trim();

const numCell = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const s = String(v).replace(/\s/g, '').replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** Chuẩn hóa tên để so khớp nghi bán nhầm mã */
export function normalizeName(ten: string): string {
  return ten
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function nameTokens(ten: string): string[] {
  return normalizeName(ten)
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

/** Jaccard trên token tên */
export function nameSimilarity(a: string, b: string): number {
  const ta = new Set(nameTokens(a));
  const tb = new Set(nameTokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const union = ta.size + tb.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Đọc file Excel bổ sung: cột mã hàng + (nhóm | category) + (giá | đơn giá | gia von…).
 * Header linh hoạt; không bắt buộc đủ cả nhóm và giá.
 */
export function parseMetaWorkbook(buf: ArrayBuffer): {
  meta: Record<string, ProductMeta>;
  warnings: string[];
} {
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const warnings: string[] = [];
  const meta: Record<string, ProductMeta> = {};

  if (!raw.length) {
    warnings.push('Sheet trống.');
    return { meta, warnings };
  }

  const keys = Object.keys(raw[0]);
  const findKey = (preds: RegExp[]) =>
    keys.find((k) => preds.some((p) => p.test(k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())));

  const maKey =
    findKey([/^ma\s*hang/, /^ma_hang/, /^sku/, /^ma$/]) ||
    keys.find((k) => /ma/.test(k.toLowerCase()) && /hang|hh|sku/.test(k.toLowerCase()));
  const nhomKey = findKey([/^nhom/, /category/, /nhom\s*hang/, /loai/]);
  const giaKey = findKey([/^gia\s*von/, /^don\s*gia/, /^gia$/, /unit\s*cost/, /gia\s*ban/]);

  if (!maKey) {
    warnings.push('Không thấy cột mã hàng. Cần header kiểu “Mã hàng”.');
    return { meta, warnings };
  }

  for (const row of raw) {
    const ma = cell(row[maKey]);
    if (!ma) continue;
    const nhom = nhomKey ? cell(row[nhomKey]) : '';
    const gia = giaKey ? numCell(row[giaKey]) : null;
    const prev = meta[ma] || { nhom: '', giaVon: null };
    meta[ma] = {
      nhom: nhom || prev.nhom,
      giaVon: gia != null ? gia : prev.giaVon,
      categoryGroup: prev.categoryGroup ?? null,
      skuIndustry: prev.skuIndustry ?? null,
    };
  }

  if (!nhomKey) warnings.push('Không thấy cột nhóm — sẽ dùng map danh mục sẵn có (nếu có).');
  if (!giaKey) warnings.push('Không thấy cột giá — cấn trừ sẽ ưu tiên theo số lượng + tên giống.');

  return { meta, warnings };
}

export function enrichReportRows(
  rows: ExportReportRow[],
  opts: {
    meta?: Record<string, ProductMeta>;
    nhomMap?: Record<string, string>;
  } = {}
): EnrichedReportRow[] {
  const meta = opts.meta || {};
  const nhomMap = opts.nhomMap || {};
  return rows.map((r) => {
    const m = meta[r.maHang];
    const nhom = (m?.nhom || nhomMap[r.maHang] || '').trim() || UNGROUPED;
    const giaVon = m?.giaVon ?? null;
    const absDiff = r.chenhLech == null ? null : Math.abs(r.chenhLech);
    const giaTriLech = giaVon != null && absDiff != null ? absDiff * giaVon : null;
    const categoryGroup = (m?.categoryGroup || '').trim() || null;
    const skuIndustry = (m?.skuIndustry || '').trim() || null;
    const productKind = classifyProductKind({ categoryGroup, skuIndustry, nhom });
    return { ...r, nhom, giaVon, giaTriLech, categoryGroup, skuIndustry, productKind };
  });
}

export { UNGROUPED };
