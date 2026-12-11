/** Nhãn / format dùng chung UI đổi mã — không phụ thuộc server/DB. */

export type CountStatus =
  | 'chua_kiem'
  | 'thieu'
  | 'du'
  | 'khop'
  | 'khong_ton'
  | 'ngoai_dm';

export type SearchHitBase = {
  maHang: string;
  maVach: string;
  ten: string;
  dvt: string;
  catalogKind: 'in' | 'out';
};

export type EnrichedSearchHit = SearchHitBase & {
  ton: number | null;
  daKiem: number | null;
  countRows: number;
  giaBan: number | null;
  status: CountStatus;
  statusLabel: string;
  rank: number;
};

const EPS = 0.001;

export function statusLabelOf(status: CountStatus): string {
  switch (status) {
    case 'chua_kiem':
      return 'Chưa kiểm';
    case 'thieu':
      return 'Kiểm thiếu';
    case 'du':
      return 'Dư hàng';
    case 'khop':
      return 'Khớp';
    case 'khong_ton':
      return 'Không có tồn đợt';
    case 'ngoai_dm':
      return 'Ngoài DM';
  }
}

/** Ưu tiên mã chưa kiểm / kiểm thiếu khi chọn mã thay thế ngoài danh mục. */
export function rankOf(status: CountStatus, catalogKind: 'in' | 'out'): number {
  if (catalogKind === 'out') return 90 + (status === 'ngoai_dm' ? 0 : 1);
  switch (status) {
    case 'chua_kiem':
      return 0;
    case 'thieu':
      return 1;
    case 'khong_ton':
      return 2;
    case 'khop':
      return 3;
    case 'du':
      return 4;
    default:
      return 5;
  }
}

export function deriveCountStatus(opts: {
  catalogKind: 'in' | 'out';
  ton: number | null;
  daKiem: number | null;
  countRows: number;
}): CountStatus {
  const { catalogKind, ton, daKiem, countRows } = opts;
  if (catalogKind === 'out') return 'ngoai_dm';

  const hasCount = countRows > 0 && daKiem != null;
  const stock = ton == null ? 0 : ton;
  const inStockSnap = ton != null && ton > EPS;

  if (!hasCount) {
    return inStockSnap ? 'chua_kiem' : 'khong_ton';
  }

  const actual = daKiem as number;
  if (!inStockSnap && actual <= EPS) return 'khong_ton';
  if (actual - stock > EPS) return 'du';
  if (stock - actual > EPS) return 'thieu';
  return 'khop';
}

export function formatQtyLabel(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const n = Number(v);
  if (Math.abs(n - Math.round(n)) < EPS) return String(Math.round(n));
  return String(Math.round(n * 100) / 100);
}

export function formatMoneyVnd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v <= 0) return '—';
  return `${Math.round(v).toLocaleString('vi-VN')}₫`;
}
