import {
  absQty,
  effectiveActualQty,
  effectiveDiff,
  effectiveStatus,
  isUncountedInCatalog,
  QTY_EPS,
} from '@/lib/uncounted-shortage';

export type KhopKhoInput = {
  slHeThong: number;
  slThucTe: number | null;
  daKiem: boolean;
  ngoaiDanhMuc: boolean;
  trangThai: string;
  giaVon: number | null;
};

export type KhopKhoBucket = {
  skus: number;
  qty: number;
  value: number | null;
  missingPrice: number;
};

export type KhopKhoTotals = {
  match: KhopKhoBucket;
  surplus: KhopKhoBucket;
  shortage: KhopKhoBucket;
  /** Trong số thiếu: mã chưa kiểm tính A=0. */
  uncountedAsShortage: number;
  uncountedAsShortageQty: number;
  uncountedAsShortageValue: number | null;
  outside: number;
  hasAnyPrice: boolean;
};

export type StatusValueRow = {
  name: string;
  sku: number;
  qty: number;
  value: number | null;
  pct: number | null;
};

function emptyBucket(): KhopKhoBucket {
  return { skus: 0, qty: 0, value: 0, missingPrice: 0 };
}

function addPriced(bucket: KhopKhoBucket, qty: number, giaVon: number | null, hasAnyPrice: { v: boolean }) {
  bucket.skus += 1;
  bucket.qty += qty;
  if (giaVon == null) {
    bucket.missingPrice += 1;
    return;
  }
  hasAnyPrice.v = true;
  bucket.value = (bucket.value || 0) + qty * giaVon;
}

function finalize(bucket: KhopKhoBucket, hasAnyPrice: boolean): KhopKhoBucket {
  return {
    ...bucket,
    value: hasAnyPrice ? bucket.value : null,
  };
}

/**
 * Khớp kho / dư / thiếu cho K9 và phân tích.
 * Chưa kiểm trong DM: A = 0 → thiếu (tồn sổ > 0) hoặc khớp (tồn 0).
 * Ngoài DM không vào khớp/dư/thiếu — đếm riêng.
 */
export function buildKhopKhoTotals(rows: KhopKhoInput[]): KhopKhoTotals {
  const match = emptyBucket();
  const surplus = emptyBucket();
  const shortage = emptyBucket();
  const priced = { v: false };
  let uncountedAsShortage = 0;
  let uncountedAsShortageQty = 0;
  let uncountedAsShortageValue = 0;
  let outside = 0;

  for (const r of rows) {
    if (r.ngoaiDanhMuc) {
      outside += 1;
      continue;
    }
    const status = effectiveStatus(r);
    const diff = effectiveDiff(r) ?? 0;
    const actual = effectiveActualQty(r) ?? 0;
    if (status === 'Khớp') {
      addPriced(match, absQty(r.daKiem ? actual : r.slHeThong), r.giaVon, priced);
    } else if (status === 'Dư hàng') {
      addPriced(surplus, absQty(diff), r.giaVon, priced);
    } else if (status === 'Thiếu hàng') {
      addPriced(shortage, absQty(diff), r.giaVon, priced);
      if (isUncountedInCatalog(r) && r.slHeThong > QTY_EPS) {
        uncountedAsShortage += 1;
        uncountedAsShortageQty += absQty(r.slHeThong);
        if (r.giaVon != null) uncountedAsShortageValue += absQty(r.slHeThong) * r.giaVon;
      }
    }
  }

  const hasAnyPrice = priced.v;
  return {
    match: finalize(match, hasAnyPrice),
    surplus: finalize(surplus, hasAnyPrice),
    shortage: finalize(shortage, hasAnyPrice),
    uncountedAsShortage,
    uncountedAsShortageQty,
    uncountedAsShortageValue: hasAnyPrice ? uncountedAsShortageValue : null,
    outside,
    hasAnyPrice,
  };
}

/** Cơ cấu trạng thái theo giá trị tồn thực tế (A × giá vốn). Chưa kiểm → A=0. */
export function buildStatusValueRows(rows: KhopKhoInput[]): StatusValueRow[] {
  const order = ['Khớp', 'Dư hàng', 'Thiếu hàng', 'Ngoài danh mục'] as const;
  const acc = new Map<string, { sku: number; qty: number; value: number; missing: number }>();
  for (const name of order) acc.set(name, { sku: 0, qty: 0, value: 0, missing: 0 });
  let hasAnyPrice = false;

  for (const r of rows) {
    const name = r.ngoaiDanhMuc ? 'Ngoài danh mục' : effectiveStatus(r);
    const bucket = acc.get(name) || { sku: 0, qty: 0, value: 0, missing: 0 };
    const actual = effectiveActualQty(r) ?? 0;
    bucket.sku += 1;
    bucket.qty += actual;
    if (r.giaVon == null) bucket.missing += 1;
    else {
      hasAnyPrice = true;
      bucket.value += actual * r.giaVon;
    }
    acc.set(name, bucket);
  }

  const totalValue = [...acc.values()].reduce((s, b) => s + b.value, 0);
  return order.map((name) => {
    const b = acc.get(name)!;
    const value = hasAnyPrice ? b.value : null;
    return {
      name,
      sku: b.sku,
      qty: b.qty,
      value,
      pct: value != null && totalValue > 0 ? Math.round((value / totalValue) * 1000) / 10 : null,
    };
  });
}

export function toKhopKhoInput(
  r: {
    slHeThong: number;
    slThucTe: number | null;
    daKiem: boolean;
    ngoaiDanhMuc: boolean;
    trangThai: string;
  },
  giaVon: number | null
): KhopKhoInput {
  return {
    slHeThong: r.slHeThong,
    slThucTe: r.slThucTe,
    daKiem: r.daKiem,
    ngoaiDanhMuc: r.ngoaiDanhMuc,
    trangThai: r.trangThai,
    giaVon,
  };
}
