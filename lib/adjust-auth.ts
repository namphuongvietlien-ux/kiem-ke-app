function normName(userName: string): string {
  return userName.trim().toLowerCase();
}

/** Phuong: xem và sửa mọi thao tác quản trị (API ghi vẫn cần PIN). */
export function isFullAdminName(userName: string): boolean {
  return normName(userName) === 'phuong';
}

/** Tên `admin`: xem toàn bộ giao diện kiểm kê, không ghi/sửa. */
export function isViewerName(userName: string): boolean {
  return normName(userName) === 'admin';
}

/** Mở được các trang/khối mà nhân viên không thấy. */
export function canViewAllName(userName: string): boolean {
  return isFullAdminName(userName) || isViewerName(userName);
}

/** Ai được vào trang điều chỉnh / kế toán (UI soft-gate; API ghi vẫn cần PIN). */
export function canAccessAdjustUi(userName: string): boolean {
  const n = normName(userName);
  if (!n) return false;
  if (n === 'phuong' || n === 'admin') return true;
  if (n.includes('ketoan') || n.includes('ke toan') || n.includes('kế toán') || n === 'kt') return true;
  return false;
}

export function isKetoanName(userName: string): boolean {
  const n = userName.trim().toLowerCase();
  return n.includes('ketoan') || n.includes('ke toan') || n.includes('kế toán') || n === 'kt';
}

/** Người được ghi điều chỉnh kiểm kê (mở đợt, sửa lịch sử). Kế toán không nằm ở đây. */
export function isAdminActor(userName: string): boolean {
  return isFullAdminName(userName);
}

/** Sửa phần kế toán: xác nhận / từ chối / SL đề xuất / đánh dấu upload / file MISA. */
export function canEditAccounting(userName: string): boolean {
  return isFullAdminName(userName) || isKetoanName(userName);
}
