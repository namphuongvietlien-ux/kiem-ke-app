import { db } from '@/lib/supabase';
import { rememberedOutsideFromRpc, type OutsideRemembered } from '@/lib/outside-remember';

export type RememberedOutsideLookup = {
  product: OutsideRemembered;
  sessionId: number | null;
  counted: { totalCounted: number; countedBy: string; countRows: number };
};

/** Tra mã ngoài danh mục đã lưu trong đợt đang mở của kho. Không đụng danh mục. */
export async function lookupRememberedOutside(
  store: string,
  code: string
): Promise<RememberedOutsideLookup | null> {
  const trimmed = String(code || '').trim();
  if (!store || !trimmed) return null;

  const { data, error } = await db().rpc('lookup_outside_remembered', {
    p_store: store,
    p_code: trimmed,
  });
  if (error) throw error;

  const row = (data || {}) as Record<string, unknown>;
  if (row.ok === false) return null;
  const product = rememberedOutsideFromRpc(row);
  if (!product) return null;

  const counted = (row.counted || {}) as Record<string, unknown>;
  return {
    product,
    sessionId: row.sessionId == null ? null : Number(row.sessionId),
    counted: {
      totalCounted: Number(counted.total ?? 0),
      countedBy: String(counted.by ?? ''),
      countRows: Number(counted.rows ?? 0),
    },
  };
}
