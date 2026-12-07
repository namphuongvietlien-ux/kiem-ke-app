import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// Server-only: dùng khóa bí mật, KHÔNG bao giờ đưa xuống trình duyệt.
function makeClient(url: string, key: string) {
  return createClient(url, key, {
    db: { schema: 'kiemke' },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

let client: ReturnType<typeof makeClient> | null = null;

export function db() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error('Thiếu SUPABASE_URL hoặc SUPABASE_SECRET_KEY trong biến môi trường');
  }
  client = makeClient(url, key);
  return client;
}

// Danh sách kho gần như không đổi -> nhớ trong bộ nhớ để khỏi hỏi DB mỗi request.
const storeCache = new Map<string, number>();
let storeCacheAt = 0;
const STORE_TTL_MS = 10 * 60 * 1000;

export async function getStoreId(name: string): Promise<number | null> {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return null;
  if (Date.now() - storeCacheAt > STORE_TTL_MS) {
    storeCache.clear();
  }
  const cached = storeCache.get(key);
  if (cached) return cached;

  const { data, error } = await db().from('stores').select('id,name');
  if (error) throw error;
  storeCache.clear();
  for (const s of data || []) storeCache.set(String(s.name).trim().toLowerCase(), s.id);
  storeCacheAt = Date.now();
  return storeCache.get(key) ?? null;
}

/** Xem hết lịch sử đợt (Phuong hoặc tên admin chỉ-xem). Không dùng để cho phép sửa. */
export function isAdminName(name: unknown): boolean {
  const n = String(name || '').trim().toLowerCase();
  return n === 'phuong' || n === 'admin';
}

// Escape ký tự đặc biệt của LIKE/ILIKE
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function fail(error: unknown, status?: number) {
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : String(error);
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';

  // 55000 = quy tắc nghiệp vụ trong database (đợt đã chốt, kho chưa mở đợt...), 22023 = dữ liệu không hợp lệ
  const resolved = status ?? (code === '55000' ? 409 : code === '22023' ? 400 : 500);
  console.error('API error:', code, message);
  return NextResponse.json({ success: false, error: message, code }, { status: resolved });
}
