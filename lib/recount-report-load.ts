import { db } from '@/lib/supabase';
import {
  SESSION_ADMIN_LOCATION,
  buildRecountReport,
  locationNorm,
  pickAuditQty,
  pickAuditText,
  type CountAuditInput,
  type OverrideAuditInput,
  type RecountReport,
  type RecountSkuInput,
  type RecountZoneInput,
} from '@/lib/recount-report';

const PAGE = 1000;

type ZoneDb = {
  location: string;
  status: string;
  in_sample: boolean;
  started_at: string | null;
  started_by: string | null;
  completed_at: string | null;
  completed_by: string | null;
  original_total_qty: number | string | null;
  recount_total_qty: number | string | null;
  sku_mismatch_count: number | null;
};

type CompareDb = {
  ma_hang: string;
  ten_hang: string;
  dvt: string;
  is_outside: boolean;
  original_qty: number | string;
  recount_qty: number | string;
  has_admin_override?: boolean;
};

type RecountCountDb = {
  location: string;
  ma_hang: string;
  count_qty: number | string;
};

type AuditDb = {
  id: number;
  entity_type: string;
  action: string;
  actor: string;
  before_data: unknown;
  after_data: unknown;
  note: string | null;
  created_at: string;
};

type OverrideDb = {
  location: string;
  ma_hang: string;
  recount_qty: number | string | null;
};

async function loadPages<T>(run: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await run(from, from + PAGE - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

function toNum(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function loadRecountReport(sessionId: number): Promise<RecountReport> {
  const zonesDb = await loadPages<ZoneDb>((from, to) =>
    db()
      .from('recount_zones')
      .select(
        'location,status,in_sample,started_at,started_by,completed_at,completed_by,original_total_qty,recount_total_qty,sku_mismatch_count'
      )
      .eq('session_id', sessionId)
      .order('location')
      .range(from, to)
  );

  const recountCounts = await loadPages<RecountCountDb>((from, to) =>
    db()
      .from('recount_counts')
      .select('location,ma_hang,count_qty')
      .eq('session_id', sessionId)
      .range(from, to)
  );

  const rawRecount = new Map<string, number>();
  for (const row of recountCounts) {
    const key = `${locationNorm(row.location)}|${row.ma_hang}`;
    rawRecount.set(key, (rawRecount.get(key) || 0) + (Number(row.count_qty) || 0));
  }

  const overrides = await loadPages<OverrideDb>((from, to) =>
    db()
      .from('recount_sku_overrides')
      .select('location,ma_hang,recount_qty')
      .eq('session_id', sessionId)
      .range(from, to)
  );
  const overrideKeys = new Set(overrides.map((o) => `${locationNorm(o.location)}|${o.ma_hang}`));

  const zones: RecountZoneInput[] = zonesDb.map((z) => ({
    location: z.location || '',
    status: z.status,
    inSample: Boolean(z.in_sample),
    startedAt: z.started_at,
    startedBy: z.started_by,
    completedAt: z.completed_at,
    completedBy: z.completed_by,
    snapshotOriginalQty: toNum(z.original_total_qty),
    snapshotRecountQty: toNum(z.recount_total_qty),
    snapshotMismatchCount: z.sku_mismatch_count,
  }));

  const skus: RecountSkuInput[] = [];
  for (const zone of zones) {
    if (zone.status !== 'open' && zone.status !== 'completed') continue;
    const compare = await loadPages<CompareDb>((from, to) =>
      db()
        .rpc('recount_zone_compare', { p_session_id: sessionId, p_location: zone.location })
        .range(from, to)
    );
    for (const row of compare) {
      const key = `${locationNorm(zone.location)}|${row.ma_hang}`;
      skus.push({
        location: zone.location,
        maHang: row.ma_hang,
        tenHang: row.ten_hang,
        dvt: row.dvt,
        isOutside: Boolean(row.is_outside),
        firstQty: Number(row.original_qty) || 0,
        recountQtyRaw: rawRecount.get(key) || 0,
        recountQtyEffective: Number(row.recount_qty) || 0,
        hasAdminOverride: Boolean(row.has_admin_override) || overrideKeys.has(key),
      });
    }
  }

  const audits = await loadPages<AuditDb>((from, to) =>
    db()
      .from('audit_log')
      .select('id,entity_type,action,actor,before_data,after_data,note,created_at')
      .eq('session_id', sessionId)
      .in('entity_type', ['count', 'recount_override'])
      .order('created_at', { ascending: true })
      .range(from, to)
  );

  const countEdits: CountAuditInput[] = audits
    .filter((a) => a.entity_type === 'count')
    .map((a) => ({
      id: a.id,
      action: a.action,
      actor: a.actor,
      createdAt: a.created_at,
      maHang: pickAuditText(a.after_data, ['maHang', 'ma_hang']) || pickAuditText(a.before_data, ['maHang', 'ma_hang']),
      locationBefore: pickAuditText(a.before_data, ['location']),
      locationAfter:
        a.action === 'delete'
          ? pickAuditText(a.before_data, ['location'])
          : pickAuditText(a.after_data, ['location']) || pickAuditText(a.before_data, ['location']),
      qtyBefore: pickAuditQty(a.before_data, ['countQty', 'count_qty']),
      qtyAfter: a.action === 'delete' ? null : pickAuditQty(a.after_data, ['countQty', 'count_qty']),
    }));

  const overrideEdits: OverrideAuditInput[] = audits
    .filter((a) => a.entity_type === 'recount_override')
    .map((a) => ({
      id: a.id,
      action: a.action,
      actor: a.actor,
      createdAt: a.created_at,
      note: a.note || '',
      maHang: pickAuditText(a.after_data, ['maHang']) || pickAuditText(a.before_data, ['maHang']),
      location:
        pickAuditText(a.after_data, ['location']) ||
        pickAuditText(a.before_data, ['location']) ||
        SESSION_ADMIN_LOCATION,
      recountQtyBefore: pickAuditQty(a.before_data, ['recountQty']),
      recountQtyAfter: a.action === 'delete' ? null : pickAuditQty(a.after_data, ['recountQty']),
      actualStockBefore: pickAuditQty(a.before_data, ['actualStockQty']),
      actualStockAfter: a.action === 'delete' ? null : pickAuditQty(a.after_data, ['actualStockQty']),
    }));

  return buildRecountReport({ zones, skus, countEdits, overrideEdits });
}
