import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ExportReportRow } from '@/lib/export-report';

/** Bộ lọc danh mục dùng chung các trang báo cáo */
export type CatalogScope = 'all' | 'in' | 'out';

export const CATALOG_SCOPE_LABEL: Record<CatalogScope, string> = {
  all: 'Tất cả',
  in: 'Trong danh mục',
  out: 'Ngoài danh mục',
};

export function filterByCatalogScope<T extends { ngoaiDanhMuc?: boolean }>(
  rows: T[],
  scope: CatalogScope
): T[] {
  if (scope === 'in') return rows.filter((r) => !r.ngoaiDanhMuc);
  if (scope === 'out') return rows.filter((r) => Boolean(r.ngoaiDanhMuc));
  return rows;
}

export function catalogScopeCounts(rows: { ngoaiDanhMuc?: boolean }[]): {
  all: number;
  in: number;
  out: number;
} {
  let inn = 0;
  let out = 0;
  for (const r of rows) {
    if (r.ngoaiDanhMuc) out++;
    else inn++;
  }
  return { all: rows.length, in: inn, out };
}

export function catalogBadge(ngoaiDanhMuc: boolean): { label: string; className: string } {
  return ngoaiDanhMuc
    ? { label: 'Ngoài DM', className: 'bg-warning text-dark' }
    : { label: 'Trong DM', className: 'bg-success' };
}

export type { EnrichedReportRow, ExportReportRow };
