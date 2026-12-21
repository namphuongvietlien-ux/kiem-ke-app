import { NextResponse } from 'next/server';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess, checkAdminAccess } from '@/lib/admin-auth';
import { isFullAdminName, isViewerName } from '@/lib/adjust-auth';
import { parseSessionId, resolveSession, sessionPayload } from '@/lib/session';
import { isoDateInVietnam, sanitizeSalesSkuUnits, type SalesReject } from '@/lib/sales-ledger';
import {
  buildSalesPreview,
  salesApplyTargets,
  type AltUnit,
  type StockBookRow,
} from '@/lib/sales-stock';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const bad = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function loadStock(sessionId: number): Promise<StockBookRow[]> {
  const rows: StockBookRow[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from('stock')
      .select('ma_hang,ten,dvt,qty,open_qty,sales_applied_qty')
      .eq('session_id', sessionId)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = data || [];
    for (const r of page as {
      ma_hang: string;
      ten: string;
      dvt: string;
      qty: number | string;
      open_qty: number | string | null;
      sales_applied_qty: number | string | null;
    }[]) {
      rows.push({
        maHang: r.ma_hang,
        ten: r.ten || '',
        dvt: r.dvt || '-',
        qty: Number(r.qty) || 0,
        openQty: r.open_qty == null || r.open_qty === '' ? null : Number(r.open_qty),
        salesAppliedQty: Number(r.sales_applied_qty) || 0,
      });
    }
    if (page.length < PAGE) break;
  }
  return rows;
}

async function loadAlts(maList: string[]): Promise<AltUnit[]> {
  if (maList.length === 0) return [];
  const out: AltUnit[] = [];
  for (let i = 0; i < maList.length; i += 200) {
    const chunk = maList.slice(i, i + 200);
    const { data, error } = await db()
      .from('product_barcodes')
      .select('ma_hang,dvt,ty_le')
      .in('ma_hang', chunk);
    if (error) throw error;
    for (const r of (data || []) as { ma_hang: string; dvt: string; ty_le: number | string | null }[]) {
      out.push({
        maHang: r.ma_hang,
        dvt: r.dvt || '',
        tyLe: r.ty_le == null || r.ty_le === '' ? null : Number(r.ty_le),
      });
    }
  }
  return out;
}

async function loadCountedSkus(sessionId: number): Promise<Set<string>> {
  const set = new Set<string>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from('counts')
      .select('ma_hang')
      .eq('session_id', sessionId)
      .eq('is_outside', false)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = data || [];
    for (const r of page as { ma_hang: string }[]) set.add(r.ma_hang);
    if (page.length < PAGE) break;
  }
  return set;
}

async function lastRun(sessionId: number) {
  const { data, error } = await db()
    .from('sales_stock_runs')
    .select('id,from_date,through_date,file_name,applied_by,sku_changed,qty_sold,created_at')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function lockedZones(sessionId: number) {
  const { data, error } = await db().rpc('zones_for_session', { p_session_id: sessionId });
  if (error) throw error;
  const zones = (data || []) as { location_label?: string; location?: string; locked?: boolean; count_rows?: number }[];
  return {
    locked: zones.filter((z) => z.locked).map((z) => z.location_label || z.location || ''),
    counted: zones.filter((z) => Number(z.count_rows || 0) > 0).length,
  };
}

function parseDates(fromDate: unknown, throughDate: unknown, fallbackFrom: string | null) {
  const from = String(fromDate || fallbackFrom || '').trim();
  const through = String(throughDate || '').trim();
  if (!DATE_RE.test(from) || !DATE_RE.test(through)) {
    throw Object.assign(new Error('Chọn đủ ngày bắt đầu và ngày kết thúc (yyyy-mm-dd)'), { code: '22023' });
  }
  if (through < from) {
    throw Object.assign(new Error('Ngày kết thúc phải từ ngày bắt đầu trở đi'), { code: '22023' });
  }
  return { from, through };
}

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const store = (params.get('store') || '').trim();
    if (!store) return bad('Thiếu tên kho');
    const user = params.get('user');
    if (!isFullAdminName(String(user || ''))) {
      const auth = allowReadAccess(request, params.get('pin'), user);
      if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const session = await resolveSession(store, parseSessionId(params.get('sessionId')));
    if (!session) return NextResponse.json({ success: true, session: null, lastRun: null });

    const zones = await lockedZones(session.id);
    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      defaultFromDate: isoDateInVietnam(session.stock_taken_at || session.opened_at),
      lastRun: await lastRun(session.id),
      lockedZones: zones.locked,
      countedZones: zones.counted,
    });
  } catch (error) {
    return fail(error);
  }
}

// POST { action: 'preview' | 'apply', store, sessionId?, pin, user, fromDate, throughDate, units, fileName?, parseRejected? }
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action || '');
    const store = String(body.store || '').trim();
    const user = String(body.user || '').trim() || 'admin';
    if (!store) return bad('Thiếu tên kho');

    if (action === 'preview') {
      if (!isFullAdminName(user)) {
        const auth = allowReadAccess(request, body.pin, user);
        if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
      }
    } else if (action === 'apply') {
      if (isViewerName(user)) {
        return NextResponse.json({ success: false, error: 'Tên admin chỉ được xem, không áp bán hàng' }, { status: 403 });
      }
      const auth = checkAdminAccess(request, body.pin);
      if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    } else {
      return bad('Hành động không hợp lệ');
    }

    const session = await resolveSession(store, parseSessionId(body.sessionId));
    if (!session) return bad('Kho chưa có đợt kiểm kê đang mở', 409);
    if (action === 'apply' && session.status !== 'open') {
      return bad('Chỉ áp bán hàng vào đợt đang mở', 409);
    }
    if (action === 'preview' && session.status !== 'open') {
      return bad('Chỉ xem trước / áp bán hàng trên đợt đang mở', 409);
    }

    const fallbackFrom = isoDateInVietnam(session.stock_taken_at || session.opened_at);
    const { from, through } = parseDates(body.fromDate, body.throughDate, fallbackFrom);
    const units = sanitizeSalesSkuUnits(body.units);
    const parseRejected = Array.isArray(body.parseRejected) ? (body.parseRejected as SalesReject[]).slice(0, 500) : [];

    const stock = await loadStock(session.id);
    const skuNeed = [...new Set(units.map((u) => u.maHang))];
    const [alts, counted] = await Promise.all([loadAlts(skuNeed), loadCountedSkus(session.id)]);
    const preview = buildSalesPreview({ units, stock, alts, countedSkus: counted });
    const rejected = [...parseRejected, ...preview.rejected];
    const zones = await lockedZones(session.id);

    if (action === 'preview') {
      return NextResponse.json({
        success: true,
        session: sessionPayload(session),
        fromDate: from,
        throughDate: through,
        preview: {
          ...preview,
          rejected,
          apply: preview.apply.slice(0, 400),
          applyTotal: preview.apply.length,
        },
        lockedZones: zones.locked,
        countedZones: zones.counted,
        lastRun: await lastRun(session.id),
      });
    }

    const targets = salesApplyTargets(preview, stock);
    if (targets.length === 0) {
      return NextResponse.json({
        success: true,
        unchanged: true,
        session: sessionPayload(session),
        preview: { ...preview, rejected, applyTotal: preview.apply.length },
        result: { skuChanged: 0, qtySold: 0 },
      });
    }

    const { data, error } = await db().rpc('apply_session_sales', {
      p_session_id: session.id,
      p_rows: targets,
      p_from: from,
      p_through: through,
      p_by: user,
      p_file: String(body.fileName || '').slice(0, 180),
      p_note: `Áp sổ bán ${from} → ${through}`,
    });
    if (error) throw error;

    return NextResponse.json({
      success: true,
      session: sessionPayload(session),
      result: data,
      preview: {
        apply: preview.apply.slice(0, 400),
        applyTotal: preview.apply.length,
        rejected,
        unchanged: preview.unchanged,
        soldSku: preview.soldSku,
        warningNegative: preview.warningNegative,
      },
      lockedZones: zones.locked,
    });
  } catch (error) {
    return fail(error);
  }
}
