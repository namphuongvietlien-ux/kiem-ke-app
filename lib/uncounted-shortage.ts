import type { ExportReportRow } from '@/lib/export-report';

/** Ngưỡng số lượng giống báo cáo v2. */
export const QTY_EPS = 0.001;

export const CHUA_KIEM_TINH_THIEU_NOTE = 'Chưa kiểm — tính thiếu hàng (A=0)';

type QtyRow = {
  daKiem: boolean;
  ngoaiDanhMuc: boolean;
  slThucTe: number | null;
  slHeThong: number;
  trangThai: string;
};

/** Mã trong DM chưa có lượt đếm — báo cáo vận hành vẫn ghi «Chưa kiểm». */
export function isUncountedInCatalog(r: { daKiem: boolean; ngoaiDanhMuc: boolean }): boolean {
  return !r.daKiem && !r.ngoaiDanhMuc;
}

/**
 * Tồn thực tế dùng cho K9 / phân tích / khớp kho.
 * Chưa kiểm trong DM → A = 0 (coi như thiếu nếu tồn sổ > 0).
 */
export function effectiveActualQty(r: QtyRow): number | null {
  if (r.ngoaiDanhMuc) return r.slThucTe;
  if (r.daKiem) return r.slThucTe;
  return 0;
}

export function effectiveDiff(r: QtyRow): number | null {
  const a = effectiveActualQty(r);
  if (a == null) return null;
  return a - r.slHeThong;
}

/** Trạng thái lệch khi tính chưa kiểm là A=0. Không đổi cờ daKiem. */
export function effectiveStatus(r: QtyRow): string {
  if (r.ngoaiDanhMuc) return r.trangThai || 'Ngoài danh mục';
  if (r.daKiem) return r.trangThai;
  const b = r.slHeThong;
  if (Math.abs(b) <= QTY_EPS) return 'Khớp';
  if (b > QTY_EPS) return 'Thiếu hàng';
  return 'Dư hàng';
}

export function absQty(n: number | null | undefined): number {
  return Math.abs(n || 0);
}

/** Nhân bản dòng báo cáo với A/chênh/trạng thái hiệu lực — giữ daKiem gốc. */
export function withUncountedAsShortage<T extends ExportReportRow>(r: T): T {
  if (!isUncountedInCatalog(r)) return r;
  const actual = 0;
  const diff = actual - r.slHeThong;
  const note = r.ghiChu?.includes(CHUA_KIEM_TINH_THIEU_NOTE)
    ? r.ghiChu
    : [r.ghiChu, CHUA_KIEM_TINH_THIEU_NOTE].filter(Boolean).join('; ');
  return {
    ...r,
    slThucTe: actual,
    chenhLech: diff,
    trangThai: effectiveStatus(r),
    ghiChu: note,
  };
}
