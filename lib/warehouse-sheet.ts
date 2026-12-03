/** Map địa chỉ / tên kho trên Google Sheet QL Kho → tên kho trong kiemke.stores */
export const WAREHOUSE_SHEET_STORE_MAP: { test: RegExp; store: string }[] = [
  { test: /khocongty|khotong/, store: 'Kho Tổng công ty' },
  { test: /phamhung/, store: 'Kho Địa điểm kinh doanh 03' },
  { test: /vinhhoi|l22/, store: 'Kho Địa điểm kinh doanh 01' },
  { test: /duongbatrac/, store: 'Kho Địa điểm kinh doanh 02' },
  { test: /tranhungdao/, store: 'Kho Địa điểm kinh doanh 04' },
  { test: /nguyenvancu/, store: 'Kho Địa điểm kinh doanh 05' },
  { test: /178.*hoangdieu|hoangdieu.*178/, store: 'Kho Địa điểm kinh doanh 06' },
  { test: /269a|levanluong/, store: 'Kho Địa điểm kinh doanh Q7' },
];

export function foldKey(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '');
}

export function mapWarehouseSheetStore(raw: string): string | null {
  const folded = foldKey(raw);
  for (const m of WAREHOUSE_SHEET_STORE_MAP) {
    if (m.test.test(folded)) return m.store;
  }
  return null;
}

export function outsideSlugCode(name: string): string {
  const base = foldKey(name).slice(0, 24) || 'x';
  let h = 0;
  const raw = String(name || '');
  for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) >>> 0;
  return 'NDM-' + base + '-' + h.toString(36).slice(0, 5);
}
