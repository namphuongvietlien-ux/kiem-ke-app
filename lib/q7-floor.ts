/** Phân tầng mặt bằng kiểm kê Q7. L2xx là mã kệ, không phải tầng 2. */

export type Q7Zone = 'ground' | 'other';

export function foldLocation(location: string): string {
  return String(location || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tầng trệt: Tầng G, tầng trệt, G, kệ G141, Vaccin tầng G. Mọi vị trí khác là khu còn lại. */
export function isQ7GroundFloor(location: string): boolean {
  const folded = foldLocation(location);
  if (!folded) return false;
  if (folded === 'g' || folded === 'tang g' || folded === 'tang tret') return true;
  if (folded.includes('tang g') || folded.includes('tang tret')) return true;
  if (/^g(?:$|[\s-]*\d)/.test(folded)) return true;
  if (/^g\s*-/.test(folded)) return true;
  return false;
}

export function classifyQ7Zone(location: string): Q7Zone {
  return isQ7GroundFloor(location) ? 'ground' : 'other';
}

/** Tầng 2 để ghi chú. Không dùng để chọn kho: tầng 2 đã nằm trong khu còn lại. */
export function isQ7Floor2(location: string): boolean {
  const folded = foldLocation(location);
  if (!folded || isQ7GroundFloor(location)) return false;
  if (folded.includes('lau 2') || folded.includes('tang 2')) return true;
  return /^l2(?:$|[^0-9])/.test(folded);
}
