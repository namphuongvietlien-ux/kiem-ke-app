import statusMap from '@/lib/product-list-status.json';

/** Giá trị cột Trạng thái trên sheet "Danh sách hàng hóa". */
export const STATUS_TRACKING = 'Đang theo dõi';
export const STATUS_STOPPED = 'Ngừng theo dõi';

const LIST = statusMap as Record<string, string>;

export function productListCodeKey(code: string): string {
  return String(code || '').trim().toUpperCase();
}

/**
 * Trạng thái từ file "Danh sách hàng hóa" đã nạp vào app, khớp "Mã hàng hóa".
 * Không có trong file → null (giữ cờ tracked của danh mục kiểm kê).
 */
export function productListStatus(code: string): string | null {
  const key = productListCodeKey(code);
  if (!key) return null;
  const status = LIST[key];
  return status ? status : null;
}

export function productListStatusCounts(): { total: number; tracking: number; stopped: number } {
  let tracking = 0;
  let stopped = 0;
  for (const status of Object.values(LIST)) {
    if (status === STATUS_TRACKING) tracking += 1;
    else if (status === STATUS_STOPPED) stopped += 1;
  }
  return { total: Object.keys(LIST).length, tracking, stopped };
}
