/** Ai được vào trang điều chỉnh / kế toán (UI soft-gate; API vẫn cần PIN). */
export function canAccessAdjustUi(userName: string): boolean {
  const n = userName.trim().toLowerCase();
  if (!n) return false;
  if (n === 'phuong' || n === 'admin') return true;
  if (n.includes('ketoan') || n.includes('ke toan') || n.includes('kế toán') || n === 'kt') return true;
  return false;
}

export function isKetoanName(userName: string): boolean {
  const n = userName.trim().toLowerCase();
  return n.includes('ketoan') || n.includes('ke toan') || n.includes('kế toán') || n === 'kt';
}

export function isAdminActor(userName: string): boolean {
  const n = userName.trim().toLowerCase();
  return n === 'phuong' || n === 'admin';
}
