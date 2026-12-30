import { createClient } from '@supabase/supabase-js';
import { db } from '@/lib/supabase';
import { priceSourceOf, type CatalogPrice, type OutsideCountRow, type PostedMove, type StoppedStockRow } from '@/lib/q7-followup';
import { productListStatus, STATUS_STOPPED } from '@/lib/product-list-status';
import { stockKey, type LiveStockMap } from '@/lib/q7-discrepancy';

const PAGE = 1000;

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

export async function loadCatalogPrices(): Promise<{
  catalog: Map<string, CatalogPrice>;
  priceByMa: Map<string, number>;
  industryByMa: Map<string, string>;
  slugByProductId: Map<string, string>;
}> {
  const catalog = new Map<string, CatalogPrice>();
  const priceByMa = new Map<string, number>();
  const industryByMa = new Map<string, string>();
  const slugByProductId = new Map<string, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await webDb()
      .from('products')
      .select('id,slug,parent_sku,barcode,sku_industry,cost_price,average_cost,last_purchase_price,price')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as {
      id: string;
      slug: string;
      parent_sku: string | null;
      barcode: string | null;
      sku_industry: string | null;
      cost_price: number | null;
      average_cost: number | null;
      last_purchase_price: number | null;
      price: number | null;
    }[];
    for (const p of page) {
      if (!p.slug) continue;
      const picked = priceSourceOf(p);
      const row: CatalogPrice = {
        unitPrice: picked.unitPrice,
        source: picked.source,
        skuIndustry: p.sku_industry,
        costPrice: p.cost_price == null ? null : Number(p.cost_price),
        averageCost: p.average_cost == null ? null : Number(p.average_cost),
        lastPurchasePrice: p.last_purchase_price == null ? null : Number(p.last_purchase_price),
        salePrice: p.price == null ? null : Number(p.price),
      };
      const keys = new Set<string>();
      for (const k of [p.slug, p.parent_sku, p.barcode]) {
        const t = String(k || '').trim();
        if (!t) continue;
        keys.add(t);
        keys.add(t.toUpperCase());
        keys.add(t.toLowerCase());
      }
      for (const k of keys) catalog.set(k, row);
      slugByProductId.set(p.id, p.slug);
      if (picked.unitPrice) {
        priceByMa.set(p.slug, picked.unitPrice);
        priceByMa.set(p.slug.trim().toUpperCase(), picked.unitPrice);
      }
      if (p.sku_industry) {
        industryByMa.set(p.slug, p.sku_industry);
        industryByMa.set(p.slug.trim().toUpperCase(), p.sku_industry);
      }
    }
    if (page.length < PAGE) break;
  }
  return { catalog, priceByMa, industryByMa, slugByProductId };
}

export async function loadLiveStock(slugByProductId: Map<string, string>): Promise<{
  liveByWh: Map<string, LiveStockMap>;
  liveUpdatedAt: Record<string, string | null>;
}> {
  const warehouses: { id: string; code: string }[] = [];
  {
    const { data, error } = await webDb().from('warehouses').select('id,code');
    if (error) throw error;
    warehouses.push(...((data || []) as { id: string; code: string }[]));
  }
  const whCode = new Map(warehouses.map((w) => [w.id, w.code]));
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
      const slug = slugByProductId.get(row.product_id);
      if (!code || !slug) continue;
      const map = liveByWh.get(code) || new Map<string, number>();
      const key = stockKey(slug, row.unit || '');
      map.set(key, (map.get(key) || 0) + (Number(row.quantity) || 0));
      liveByWh.set(code, map);
      if (row.updated_at && (!liveUpdatedAt[code] || row.updated_at > liveUpdatedAt[code]!)) {
        liveUpdatedAt[code] = row.updated_at;
      }
    }
    if (page.length < PAGE) break;
  }
  return { liveByWh, liveUpdatedAt };
}

export async function loadOutsideCounts(
  sessions: { sessionId: number; storeShort: string }[]
): Promise<OutsideCountRow[]> {
  const byId = new Map(sessions.map((s) => [s.sessionId, s.storeShort]));
  const ids = sessions.map((s) => s.sessionId);
  const rows: OutsideCountRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from('counts')
      .select('id,session_id,ma_hang,ma_vach,ten,dvt,count_qty,price,location,user_name,counted_at')
      .in('session_id', ids)
      .eq('is_outside', true)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as {
      id: number;
      session_id: number;
      ma_hang: string;
      ma_vach: string | null;
      ten: string | null;
      dvt: string | null;
      count_qty: number | string;
      price: number | string | null;
      location: string | null;
      user_name: string | null;
      counted_at: string | null;
    }[];
    for (const r of page) {
      const price = r.price == null || r.price === '' ? null : Number(r.price);
      rows.push({
        id: r.id,
        sessionId: r.session_id,
        storeShort: byId.get(r.session_id) || String(r.session_id),
        maHang: r.ma_hang,
        maVach: r.ma_vach || '',
        ten: r.ten || '',
        dvt: r.dvt || '',
        qty: Number(r.count_qty) || 0,
        price: price != null && Number.isFinite(price) ? price : null,
        location: r.location || '',
        userName: r.user_name || '',
        countedAt: r.counted_at || '',
      });
    }
    if (page.length < PAGE) break;
  }
  return rows;
}

export async function loadLastCountAt(sessionIds: number[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from('counts')
      .select('session_id,ma_hang,counted_at,is_outside')
      .in('session_id', sessionIds)
      .eq('is_outside', false)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as { session_id: number; ma_hang: string; counted_at: string | null }[];
    for (const r of page) {
      if (!r.counted_at || !r.ma_hang) continue;
      const key = `${r.session_id}|${r.ma_hang.trim().toUpperCase()}`;
      const prev = map.get(key);
      if (!prev || r.counted_at > prev) map.set(key, r.counted_at);
    }
    if (page.length < PAGE) break;
  }
  return map;
}

export async function loadBookQty(sessionIds: number[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db()
      .from('stock')
      .select('session_id,ma_hang,qty')
      .in('session_id', sessionIds)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as { session_id: number; ma_hang: string; qty: number | string }[];
    for (const r of page) {
      map.set(`${r.session_id}|${String(r.ma_hang || '').trim().toUpperCase()}`, Number(r.qty) || 0);
    }
    if (page.length < PAGE) break;
  }
  return map;
}

export async function loadPostedMoves(sinceIso: string): Promise<PostedMove[]> {
  const { data: warehouses, error: whErr } = await webDb().from('warehouses').select('id,code');
  if (whErr) throw whErr;
  const whCode = new Map(((warehouses || []) as { id: string; code: string }[]).map((w) => [w.id, w.code]));

  const orders: {
    id: string;
    order_code: string;
    order_kind: string | null;
    stock_posted_at: string;
    source_warehouse_id: string | null;
    warehouse_id: string | null;
  }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await webDb()
      .from('orders')
      .select('id,order_code,order_kind,status,stock_posted_at,source_warehouse_id,warehouse_id')
      .neq('status', 'cancelled')
      .not('stock_posted_at', 'is', null)
      .gte('stock_posted_at', sinceIso)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as typeof orders;
    orders.push(...page);
    if (page.length < PAGE) break;
  }
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const moves: PostedMove[] = [];
  const ids = orders.map((o) => o.id);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await webDb()
        .from('order_items')
        .select('order_id,product_slug,product_name,quantity,unit,is_gift')
        .in('order_id', chunk)
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const page = (data || []) as {
        order_id: string;
        product_slug: string | null;
        product_name: string | null;
        quantity: number | string;
        unit: string | null;
        is_gift: boolean | null;
      }[];
      for (const item of page) {
        if (item.is_gift) continue;
        const order = orderById.get(item.order_id);
        if (!order || !item.product_slug) continue;
        moves.push({
          orderCode: order.order_code,
          orderKind: order.order_kind || '',
          postedAt: order.stock_posted_at,
          sourceCode: order.source_warehouse_id ? whCode.get(order.source_warehouse_id) || '' : '',
          destCode: order.warehouse_id ? whCode.get(order.warehouse_id) || '' : '',
          maHang: item.product_slug,
          tenHang: item.product_name || '',
          qty: Number(item.quantity) || 0,
          unit: item.unit || '',
        });
      }
      if (page.length < PAGE) break;
    }
  }
  return moves;
}

export async function loadStoppedStock(
  liveByWh: Map<string, LiveStockMap>,
  names: Map<string, string>
): Promise<StoppedStockRow[]> {
  const stopped = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db().from('products').select('ma_hang,ten,tracked').range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data || []) as { ma_hang: string; ten: string | null; tracked: boolean | null }[];
    for (const p of page) {
      const code = String(p.ma_hang || '').trim();
      if (!code) continue;
      if (p.tracked === false || productListStatus(code) === STATUS_STOPPED) stopped.add(code.toUpperCase());
      if (p.ten && !names.has(code.toUpperCase())) names.set(code.toUpperCase(), p.ten);
    }
    if (page.length < PAGE) break;
  }

  const rows: StoppedStockRow[] = [];
  for (const [warehouseCode, live] of liveByWh) {
    const qtyByMa = new Map<string, { qty: number; unit: string }>();
    for (const [key, qty] of live) {
      const [ma, unit] = key.split('|');
      const code = String(ma || '').trim().toUpperCase();
      if (!stopped.has(code) || !qty) continue;
      const prev = qtyByMa.get(code) || { qty: 0, unit: unit || '' };
      prev.qty += Number(qty) || 0;
      qtyByMa.set(code, prev);
    }
    for (const [ma, info] of qtyByMa) {
      if (!info.qty) continue;
      rows.push({
        warehouseCode,
        maHang: ma,
        tenHang: names.get(ma) || '',
        qty: info.qty,
        unit: info.unit,
        updatedAt: null,
        tracked: false,
        listStatus: productListStatus(ma),
      });
    }
  }
  return rows.sort((a, b) => b.qty - a.qty);
}
