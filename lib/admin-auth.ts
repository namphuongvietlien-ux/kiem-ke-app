import { timingSafeEqual } from 'node:crypto';
import { isKetoanName, isViewerName } from '@/lib/adjust-auth';

function safeEqual(expected: string, got: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type AdminCheck = { ok: true } | { ok: false; status: number; error: string };

// Hành động quan trọng (mở/chốt đợt, lấy tồn kho) cần mã PIN quản trị (ADMIN_PIN) hoặc header x-admin-token (ADMIN_SYNC_TOKEN).
// Tên "admin/phuong" gõ ở màn hình đăng nhập KHÔNG đủ vì ai cũng gõ được.
export function checkAdminAccess(request: Request, pin?: unknown): AdminCheck {
  const adminPin = process.env.ADMIN_PIN || '';
  const syncToken = process.env.ADMIN_SYNC_TOKEN || '';
  const pinOk = adminPin.length >= 4;
  const tokenOk = syncToken.length >= 16;

  if (!pinOk && !tokenOk) {
    return { ok: false, status: 503, error: 'Chưa cấu hình ADMIN_PIN (từ 4 ký tự) trên máy chủ' };
  }

  const header = request.headers.get('x-admin-token') || '';
  if (tokenOk && header && safeEqual(syncToken, header)) return { ok: true };

  const givenPin = typeof pin === 'string' ? pin : '';
  if (pinOk && givenPin && safeEqual(adminPin, givenPin)) return { ok: true };

  return { ok: false, status: 401, error: 'Sai mã PIN quản trị' };
}

/** Đọc báo cáo: PIN quản trị, tên `admin` (chỉ xem), hoặc tên kế toán. */
export function allowReadAccess(request: Request, pin: unknown, userName: unknown): AdminCheck {
  const auth = checkAdminAccess(request, pin);
  if (auth.ok) return auth;
  const name = String(userName || '');
  if (isViewerName(name) || isKetoanName(name)) return { ok: true };
  return auth;
}
