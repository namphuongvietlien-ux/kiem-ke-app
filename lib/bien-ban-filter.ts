/** Lọc bảng Chi tiết biên bản K9 — tìm kiếm luôn gồm mã khớp kho. */

export const BIEN_BAN_QTY_EPS = 0.001;

export type BienBanFilterRow = {
  maHang: string;
  tenHang: string;
  tonHeThong: number;
  tonThucTe: number | null;
  note: { nhomNguyenNhan: string; giaiTrinhCh: string };
};

export function isBienBanMatchedRow(r: Pick<BienBanFilterRow, 'tonHeThong' | 'tonThucTe'>): boolean {
  return r.tonThucTe != null && Math.abs(r.tonThucTe - r.tonHeThong) <= BIEN_BAN_QTY_EPS;
}

export function bienBanRowStatusLabel(r: {
  tonHeThong: number;
  tonThucTe: number | null;
  chuaKiem?: boolean;
  isOutside?: boolean;
}): string {
  if (r.isOutside) return 'Ngoài DM';
  if (r.chuaKiem) return 'Chưa kiểm';
  if (r.tonThucTe == null) return 'Chưa kiểm';
  const diff = r.tonThucTe - r.tonHeThong;
  if (Math.abs(diff) <= BIEN_BAN_QTY_EPS) return 'Khớp';
  return diff > 0 ? 'Dư hàng' : 'Thiếu hàng';
}

/**
 * `onlyLech` ẩn mã khớp khi không tìm.
 * Khi có từ khóa, tìm trên mọi dòng (kể cả khớp kho) để còn mở và sửa giải trình / số.
 */
export function filterBienBanDetails<T extends BienBanFilterRow>(
  rows: T[],
  opts: { onlyLech: boolean; query: string }
): T[] {
  const q = opts.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (q) {
      return (
        r.maHang.toLowerCase().includes(q) ||
        r.tenHang.toLowerCase().includes(q) ||
        r.note.nhomNguyenNhan.toLowerCase().includes(q) ||
        r.note.giaiTrinhCh.toLowerCase().includes(q)
      );
    }
    if (!opts.onlyLech) return true;
    if (r.tonThucTe == null) return false;
    return !isBienBanMatchedRow(r);
  });
}
