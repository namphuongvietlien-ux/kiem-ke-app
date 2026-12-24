import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { db, fail } from '@/lib/supabase';
import { allowReadAccess } from '@/lib/admin-auth';
import { resolveReportSession } from '@/lib/session';
import { STORE_LIST } from '@/lib/stores';
import { pickUnitPrice } from '@/lib/web-product-meta';
import { type SurplusSaleWorkspacePayload } from '@/lib/surplus-sale';
import {
  BRANCH_WAREHOUSE,
  Q7_COUNT_STORE,
  buildQ7DiscrepancyPlan,
  stockKey,
  type LiveStockMap,
  type Q7ReportLine,
} from '@/lib/q7-discrepancy';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type ReportRpc = {
  ma_hang: string;
  ten_hang: string;
  dvt: string;
  sl_he_thong: number | string;
  sl_thuc_te: number | string | null;
  da_kiem: boolean;
  ngoai_danh_muc: boolean;
  chenh_lech: number | string | null;
  trang_thai: string;
  so_lan_dem: number;
  so_nguoi_dem: number;
  ghi_chu: string | null;
  ton_luc_chot: number | string | null;
  chenh_lech_so_voi_chot: number | string | null;
  can_dem_lai: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let webClient: any = null;

function webDb() {
  if (webClient) return webClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Thiếu SUPABASE_URL hoặc SUPABASE_SECRET_KEY');
  webClient = createClient(url, key, {
    db: { schema: 'public' },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return webClient;
}

async function loadReport(sessionId: number): Promise<Q7ReportLine[]> {
  const PAGE = 1000;
  const rows: Q7ReportLine[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db().rpc('report', { p_session_id: sessionId }).range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as ReportRpc[];
    for (const r of page) {
      rows.push({
        maHang: r.ma_hang,
        tenHang: r.ten_hang,
        dvt: r.dvt,
        slHeThong: Number(r.sl_he_thong) || 0,
        slThucTe: r.sl_thuc_te == null || r.sl_thuc_te === '' ? null : Number(r.sl_thuc_te),
        daKiem: Boolean(r.da_kiem),
        ngoaiDanhMuc: Boolean(r.ngoai_danh_muc),
      });
    }
    if (page.length < PAGE) break;
  }
  return rows;
}

async function loadSurplus(sessionId: number): Promise<Map<string, number>> {
  const { data, error } = await db()
    .from('surplus_sale_workspace')
    .select('payload')
    .eq('session_id', sessionId)
    .maybeSingle();
  if (error) throw error;
  const payload = (data?.payload || null) as SurplusSaleWorkspacePayload | null;
  const map = new Map<string, number>();
  for (const line of payload?.lines || []) {
    if (line.selected === false) continue;
    const q = Number(line.qtyBan);
    if (!line.maHang || !Number.isFinite(q) || q <= 0) continue;
    map.set(line.maHang.trim(), q);
  }
  return map;
}

async function loadLiveAndPrices(): Promise<{
  liveByWh: Map<string, LiveStockMap>;
  priceByMa: Map<string, number>;
  liveUpdatedAt: Record<string, string | null>;
}> {
  const PAGE = 1000;
  const warehouses: { id: string; code: string }[] = [];
  {
    const { data, error } = await webDb().from('warehouses').select('id,code');
    if (error) throw error;
    warehouses.push(...((data || []) as { id: string; code: string }[]));
  }
  const whCode = new Map(warehouses.map((w) => [w.id, w.code]));

  const products: { id: string; slug: string; price: number | null }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await webDb()
      .from('products')
      .select('id,slug,cost_price,average_cost,last_purchase_price,price')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as {
      id: string;
      slug: string;
      cost_price: number | null;
      average_cost: number | null;
      last_purchase_price: number | null;
      price: number | null;
    }[];
    for (const p of page) {
      products.push({ id: p.id, slug: p.slug, price: pickUnitPrice(p) });
    }
    if (page.length < PAGE) break;
  }
  const productById = new Map(products.map((p) => [p.id, p]));
  const priceByMa = new Map<string, number>();
  for (const p of products) {
    if (p.slug && p.price && p.price > 0) priceByMa.set(p.slug, p.price);
  }

  const liveByWh = new Map<string, LiveStockMap>();
  const liveUpdatedAt: Record<string, string | null> = {};
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await webDb()
      .from('stock_on_hand')
      .select('warehouse_id,product_id,quantity,unit,updated_at')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as {
      warehouse_id: string;
      product_id: string;
      quantity: number;
      unit: string | null;
      updated_at: string | null;
    }[];
    for (const row of page) {
      const code = whCode.get(row.warehouse_id);
      const product = productById.get(row.product_id);
      if (!code || !product?.slug) continue;
      const map = liveByWh.get(code) || new Map<string, number>();
      const key = stockKey(product.slug, row.unit || '');
      map.set(key, (map.get(key) || 0) + (Number(row.quantity) || 0));
      liveByWh.set(code, map);
      if (row.updated_at && (!liveUpdatedAt[code] || row.updated_at > liveUpdatedAt[code]!)) {
        liveUpdatedAt[code] = row.updated_at;
      }
    }
    if (page.length < PAGE) break;
  }

  return { liveByWh, priceByMa, liveUpdatedAt };
}

/** Tổng hợp chênh lệch chi nhánh ↔ Q7. Chỉ đọc. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const auth = allowReadAccess(request, params.get('pin'), params.get('user'));
    if (!auth.ok) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const q7Session = await resolveReportSession(Q7_COUNT_STORE.name, null);
    if (!q7Session) {
      return NextResponse.json({ success: false, error: 'Kho Q7 chưa có đợt kiểm kê' }, { status: 404 });
    }

    const { liveByWh, priceByMa, liveUpdatedAt } = await loadLiveAndPrices();
    const q7Rows = await loadReport(q7Session.id);

    const branches = [];
    const missing: string[] = [];
    for (const store of STORE_LIST) {
      if (store.code === Q7_COUNT_STORE.code || store.code === 'KHOTCTX0001') continue;
      const wh = BRANCH_WAREHOUSE[store.name];
      if (!wh) continue;
      const session = await resolveReportSession(store.name, null);
      if (!session) {
        missing.push(store.short);
        continue;
      }
      const rows = await loadReport(session.id);
      const surplusSold = await loadSurplus(session.id);
      branches.push({
        store,
        warehouseCode: wh,
        sessionId: session.id,
        sessionStatus: session.status,
        rows,
        live: liveByWh.get(wh) || new Map(),
        surplusSold,
      });
    }

    const plan = buildQ7DiscrepancyPlan(
      branches,
      {
        sessionId: q7Session.id,
        sessionStatus: q7Session.status,
        rows: q7Rows,
        live: liveByWh.get('Q7') || new Map(),
      },
      priceByMa
    );

    const q7Counted = q7Rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).length;
    const q7Uncounted = q7Rows.filter((r) => !r.daKiem && !r.ngoaiDanhMuc).length;

    return NextResponse.json({
      success: true,
      generatedAt: new Date().toISOString(),
      rule: plan.rule,
      q7: {
        store: Q7_COUNT_STORE.name,
        short: Q7_COUNT_STORE.short,
        sessionId: q7Session.id,
        status: q7Session.status,
        stockTakenAt: q7Session.stock_taken_at,
        countedIn: q7Counted,
        uncountedIn: q7Uncounted,
        liveUpdatedAt: liveUpdatedAt.Q7 || null,
      },
      missingStores: missing,
      liveUpdatedAt,
      branches: plan.branches,
      totals: plan.totals,
      lines: plan.lines,
    });
  } catch (err) {
    return fail(err);
  }
}
