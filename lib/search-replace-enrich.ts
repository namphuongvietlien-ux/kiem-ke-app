import { db } from '@/lib/supabase';
import { resolveSession } from '@/lib/session';
import { loadWebSellPrices } from '@/lib/web-product-meta';
import {
  deriveCountStatus,
  rankOf,
  statusLabelOf,
  type EnrichedSearchHit,
  type SearchHitBase,
} from '@/lib/search-replace-labels';

export type { EnrichedSearchHit, SearchHitBase } from '@/lib/search-replace-labels';

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Gắn tồn đợt / đã kiểm / giá bán và xếp lại danh sách gợi ý đổi mã.
 * Giữ thứ tự tìm kiếm gốc làm tie-break sau rank trạng thái.
 */
export async function enrichReplaceSearchHits(
  hits: SearchHitBase[],
  opts: { store: string; sessionId?: number | null }
): Promise<EnrichedSearchHit[]> {
  if (!hits.length) return [];

  const session = await resolveSession(opts.store, opts.sessionId ?? null);
  const codes = hits.map((h) => h.maHang);

  const stockByMa = new Map<string, number>();
  const countedByMa = new Map<string, { total: number; rows: number }>();

  if (session) {
    const [{ data: stockRows, error: stockErr }, { data: countRows, error: countErr }] =
      await Promise.all([
        db().from('stock').select('ma_hang,qty').eq('session_id', session.id).in('ma_hang', codes),
        db().from('counts').select('ma_hang,count_qty').eq('session_id', session.id).in('ma_hang', codes),
      ]);
    if (stockErr) throw stockErr;
    if (countErr) throw countErr;

    for (const r of stockRows || []) {
      stockByMa.set(String((r as { ma_hang: string }).ma_hang), num((r as { qty: number }).qty));
    }

    for (const r of countRows || []) {
      const ma = String((r as { ma_hang: string }).ma_hang);
      const prev = countedByMa.get(ma) || { total: 0, rows: 0 };
      prev.total += num((r as { count_qty: number }).count_qty);
      prev.rows += 1;
      countedByMa.set(ma, prev);
    }
  }

  let prices: Record<string, number | null> = {};
  try {
    prices = await loadWebSellPrices(hits.map((h) => ({ maHang: h.maHang, maVach: h.maVach })));
  } catch {
    prices = {};
  }

  const enriched: EnrichedSearchHit[] = hits.map((h, index) => {
    const stockHit = stockByMa.has(h.maHang);
    const ton = stockHit ? (stockByMa.get(h.maHang) as number) : null;
    const counted = countedByMa.get(h.maHang);
    const daKiem = counted ? counted.total : null;
    const countRowsN = counted?.rows ?? 0;
    const status = deriveCountStatus({
      catalogKind: h.catalogKind,
      ton,
      daKiem,
      countRows: countRowsN,
    });
    return {
      ...h,
      ton,
      daKiem,
      countRows: countRowsN,
      giaBan: prices[h.maHang] ?? null,
      status,
      statusLabel: statusLabelOf(status),
      // rank * 1000 + original index → trạng thái trước, giữ độ khớp tìm kiếm
      rank: rankOf(status, h.catalogKind) * 1000 + index,
    };
  });

  enriched.sort((a, b) => a.rank - b.rank);
  return enriched;
}
