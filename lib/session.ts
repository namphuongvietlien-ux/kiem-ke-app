import { db, getStoreId } from '@/lib/supabase';

export type SessionRow = {
  id: number;
  store_id: number;
  name: string;
  status: 'open' | 'closed';
  stock_taken_at: string | null;
  opened_at: string;
  opened_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  is_legacy: boolean;
  close_stock_taken_at?: string | null;
};

const COLUMNS = 'id,store_id,name,status,stock_taken_at,opened_at,opened_by,closed_at,closed_by,is_legacy,close_stock_taken_at';

export function parseSessionId(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Đợt cần xem: nếu có sessionId thì đúng đợt đó (phải thuộc kho đang chọn), nếu không thì đợt ĐANG MỞ của kho.
export async function resolveSession(store: string, sessionId?: number | null): Promise<SessionRow | null> {
  const storeId = await getStoreId(store);
  if (!storeId) return null;

  let query = db().from('sessions').select(COLUMNS).eq('store_id', storeId);
  query = sessionId ? query.eq('id', sessionId) : query.eq('status', 'open');

  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  return (data as SessionRow | null) ?? null;
}

/**
 * Báo cáo: sessionId đúng đợt đó; không gửi id thì đợt đang mở, hoặc đợt đã chốt mới nhất nếu kho không còn đợt mở.
 * Không dùng cho ghi đếm / khóa khu — các luồng đó vẫn chỉ đợt đang mở.
 */
export async function resolveReportSession(store: string, sessionId?: number | null): Promise<SessionRow | null> {
  if (sessionId) return resolveSession(store, sessionId);
  const open = await resolveSession(store, null);
  if (open) return open;

  const storeId = await getStoreId(store);
  if (!storeId) return null;
  const { data, error } = await db()
    .from('sessions')
    .select(COLUMNS)
    .eq('store_id', storeId)
    .eq('status', 'closed')
    .order('opened_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as SessionRow | null) ?? null;
}

export function sessionPayload(s: SessionRow | null) {
  if (!s) return null;
  return {
    id: s.id,
    name: s.name,
    status: s.status,
    stockTakenAt: s.stock_taken_at,
    openedAt: s.opened_at,
    openedBy: s.opened_by,
    closedAt: s.closed_at,
    closedBy: s.closed_by,
    isLegacy: s.is_legacy,
    closeStockTakenAt: s.close_stock_taken_at ?? null,
  };
}
