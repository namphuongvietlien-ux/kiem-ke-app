// Danh sách kho. `name` là TÊN GỐC dùng làm khóa trong database, Google Sheets và app đơn hàng
// (KHÔNG đổi). `short` là tên ngắn chỉ để HIỂN THỊ cho dễ nhận diện cửa hàng.
export type StoreInfo = { code: string; name: string; short: string; address: string };

export const STORE_LIST: StoreInfo[] = [
  { code: 'KHODDKD0007', name: 'Kho Địa điểm kinh doanh Q7', short: 'K9 Quận 7', address: '269A đường Lê Văn Lương, P. Tân Hưng, TP.HCM' },
  { code: 'KHODDKD001', name: 'Kho Địa điểm kinh doanh 01', short: 'K9 Quận 4 Mới', address: 'L22-24 Cư Xá Vĩnh Hội, đường Hoàng Diệu, phường Khánh Hội, TP.HCM' },
  { code: 'KHODDKD0002', name: 'Kho Địa điểm kinh doanh 02', short: 'K9 Quận 8', address: '86A-88 đường Dương Bá Trạc, P. Chánh Hưng, TP.HCM' },
  { code: 'KHODDKD0003', name: 'Kho Địa điểm kinh doanh 03', short: 'K9 Phạm Hùng', address: '237-239 Phạm Hùng, P. Chánh Hưng, TP.HCM' },
  { code: 'KHODDKD0004', name: 'Kho Địa điểm kinh doanh 04', short: 'K9 Quận 5', address: '7 Trần Hưng Đạo, Phường An Đông, TP.HCM' },
  { code: 'KHODDKD0005', name: 'Kho Địa điểm kinh doanh 05', short: 'K9 Quận 1', address: '140 đường Nguyễn Văn Cừ, P. Cầu Ông Lãnh, TP.HCM' },
  { code: 'KHODDKD0006', name: 'Kho Địa điểm kinh doanh 06', short: 'K9 Quận 4 Cũ', address: '178 đường Hoàng Diệu, Phường Khánh Hội, TP.HCM' },
  { code: 'KHOTCTX0001', name: 'Kho Tổng công ty', short: 'K9 Quận 7', address: '' },
];

const fold = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();

// Tên hiển thị: thường là tên ngắn. Nếu hai kho trùng tên ngắn (Kho Tổng công ty cũng là "K9 Quận 7")
// thì kho đứng sau kèm tên gốc trong ngoặc để không bị nhầm khi chọn.
const displayOf = new Map<string, string>();
STORE_LIST.forEach((s, i) => {
  const dup = STORE_LIST.some((o, j) => j < i && o.short === s.short);
  displayOf.set(s.name, dup ? `${s.short} (${s.name})` : s.short);
});

const byKey = new Map<string, StoreInfo>();
// Tên gốc và mã kho được ưu tiên; tên ngắn chỉ điền khi chưa bị kho khác chiếm.
for (const s of STORE_LIST) for (const k of [s.name, s.code, `${s.code} | ${s.name}`]) byKey.set(fold(k), s);
for (const s of STORE_LIST) if (!byKey.has(fold(s.short))) byKey.set(fold(s.short), s);

/** Tìm kho theo tên gốc / mã kho / tên ngắn (không phân biệt hoa thường, dấu). */
export function findStore(input: string): StoreInfo | undefined {
  return byKey.get(fold(input || ''));
}

/** Tên gốc (khóa) của kho; nếu không nhận ra thì trả lại đúng chuỗi đầu vào. */
export function canonicalStoreName(input: string): string {
  return findStore(input)?.name ?? input;
}

/** Tên hiển thị trên giao diện / báo cáo; nếu không nhận ra thì trả lại đúng chuỗi đầu vào. */
export function displayStoreName(input: string): string {
  const s = findStore(input);
  return s ? displayOf.get(s.name) ?? s.short : input;
}
