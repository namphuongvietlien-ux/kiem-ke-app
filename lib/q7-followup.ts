import previousCount from '@/data/q7-previous-count-20260821.json';
import { isMedicalSupply, MEDICAL_SUPPLY_RULE } from '@/lib/medical-supply';
import { productListStatus, STATUS_STOPPED } from '@/lib/product-list-status';
import type { LiveStockMap, Q7DiscrepancyPlan, Q7ReportLine } from '@/lib/q7-discrepancy';
import { stockKey } from '@/lib/q7-discrepancy';

const EPS = 0.001;
const BAD_ORDER_QTY = 100000;

export const PRICE_VALUE_RULE =
  'Giá trị tồn kho thực tế = số lượng đã kiểm × đơn giá. ' +
  'Hàng trong danh mục dùng pickUnitPrice: giá vốn, rồi giá vốn trung bình, rồi giá mua gần nhất, rồi giá bán. ' +
  'Trên danh mục hiện tại giá vốn, giá vốn trung bình và giá mua gần nhất đang trống, nên đơn giá thực tế dùng giá bán. ' +
  'Hàng ngoài danh mục dùng đơn giá đã lưu trên lượt kiểm. Chi nhánh không nhập giá ngoài danh mục nên giá trị ngoài danh mục của chi nhánh bằng 0 và được đếm là chưa có giá. ' +
  'Không nhân 1.000 các đơn giá dưới 1.000. Giá lưu đúng 10 được ghi nhận là 10, kèm giá có khả năng đã định là 10.000. Không sửa giá.';

export const REMAINING_ACTION_RULE =
  'Phương án điều chuyển chỉ chuyển số trên phần mềm. Tồn phần mềm Q7 còn lại sau điều chuyển và phương án tăng hoặc giảm tồn phần mềm Q7 cho khớp số đã kiểm nằm ở báo cáo điều chỉnh Q7. ' +
  'Mục này vẫn so số đã kiểm Q7 với tồn phần mềm Q7 hiện tại trước khi áp phương án, để đối chiếu hóa đơn và xuất nhập. ' +
  'Nếu sau lần kiểm cuối có xuất hoặc nhập đã ghi trên phần mềm, số thực ước tính = số đã kiểm − xuất + nhập. ' +
  'Dư: cần hóa đơn nhập, không tăng tồn phần mềm khi chưa có hóa đơn. ' +
  'Thiếu và đã có đơn xuất Q7 sau lần kiểm: đối chiếu hóa đơn / đơn xuất. ' +
  'Thiếu và không có đơn xuất sau lần kiểm: đề xuất giảm tồn hệ thống. ' +
  'Vật tư y tế chỉ điều chỉnh MISA. Mã Q7 chưa kiểm: kiểm tiếp. ' +
  'Đơn có số lượng từ 100.000 trở lên bị loại vì số liệu đơn không dùng được.';

export type PriceSource = 'cost' | 'average' | 'purchase' | 'sale' | 'outside' | 'none';

export type CatalogPrice = {
  unitPrice: number | null;
  source: PriceSource;
  skuIndustry: string | null;
  costPrice: number | null;
  averageCost: number | null;
  lastPurchasePrice: number | null;
  salePrice: number | null;
};

export type OutsideCountRow = {
  id: number;
  sessionId: number;
  storeShort: string;
  maHang: string;
  maVach: string;
  ten: string;
  dvt: string;
  qty: number;
  price: number | null;
  location: string;
  userName: string;
  countedAt: string;
};

export type PostedMove = {
  orderCode: string;
  orderKind: string;
  postedAt: string;
  sourceCode: string;
  destCode: string;
  maHang: string;
  tenHang: string;
  qty: number;
  unit: string;
};

export type StoppedStockRow = {
  warehouseCode: string;
  maHang: string;
  tenHang: string;
  qty: number;
  unit: string;
  updatedAt: string | null;
  tracked: boolean | null;
  listStatus: string | null;
};

export type StoreCountInput = {
  storeShort: string;
  warehouseCode: string;
  sessionId: number;
  stockTakenAt: string | null;
  rows: Q7ReportLine[];
  live: LiveStockMap;
  surplusSold?: Map<string, number>;
};

export type InventoryValueRow = {
  storeShort: string;
  sessionId: number;
  inSku: number;
  inQty: number;
  inValue: number;
  inNoPriceSku: number;
  inNoPriceQty: number;
  outLines: number;
  outQty: number;
  outValue: number;
  outNoPriceLines: number;
  outNoPriceQty: number;
  totalValue: number;
  priceSource: string;
};

export type MedicalLine = {
  storeShort: string;
  sessionId: number;
  maHang: string;
  tenHang: string;
  dvt: string;
  book: number;
  counted: number;
  chenh: number;
  price: number | null;
  value: number;
};

export type NoStockIssue = {
  storeShort: string;
  warehouseCode: string;
  orderCode: string;
  orderKind: string;
  postedAt: string;
  maHang: string;
  tenHang: string;
  qty: number;
  book: number | null;
  live: number;
  note: string;
};

export type PriceTenRow = {
  countId: number;
  storeShort: string;
  maHang: string;
  ten: string;
  qty: number;
  storedPrice: number;
  storedValue: number;
  likelyPrice: number;
  likelyValue: number;
  location: string;
  userName: string;
  countedAt: string;
};

export type OutsideAnomaly = {
  storeShort: string;
  maHang: string;
  ten: string;
  qty: number;
  price: number | null;
  value: number;
  note: string;
};

export type PreviousCompareRow = {
  maHang: string;
  tenHang: string;
  previousCounted: number | null;
  previousBook: number | null;
  currentCounted: number | null;
  currentBook: number | null;
  delta: number | null;
  status: 'ca_hai' | 'chi_truoc' | 'chi_nay' | 'truoc_chua_kiem_nay';
};

export type RemainingAction = {
  maHang: string;
  tenHang: string;
  dvt: string;
  counted: number | null;
  book: number;
  live: number | null;
  issuedAfter: number;
  receivedAfter: number;
  physicalEst: number | null;
  gap: number | null;
  action: 'hoa_don_nhap' | 'hoa_don_xuat' | 'giam_ton' | 'misa_vat_tu' | 'kiem_tiep' | 'khop';
  price: number | null;
  value: number;
  note: string;
};

export type Q7Followup = {
  priceRule: string;
  medicalRule: string;
  remainingRule: string;
  priceCatalog: {
    products: number;
    withCost: number;
    withAverage: number;
    withPurchase: number;
    withSale: number;
    usedSource: string;
  };
  inventory: InventoryValueRow[];
  inventoryTotals: {
    inValue: number;
    outValue: number;
    totalValue: number;
    inNoPriceSku: number;
    outNoPriceLines: number;
  };
  medical: {
    lines: MedicalLine[];
    byStore: {
      storeShort: string;
      sessionId: number;
      sku: number;
      surplusQty: number;
      shortageQty: number;
      netValue: number;
    }[];
  };
  outside: {
    byStore: {
      storeShort: string;
      lines: number;
      sku: number;
      qty: number;
      storedValue: number;
      noPriceLines: number;
      noPriceQty: number;
      priceUnder1000Lines: number;
      priceUnder1000Value: number;
    }[];
    totals: { lines: number; qty: number; storedValue: number; noPriceLines: number };
  };
  priceTen: PriceTenRow[];
  outsideAnomalies: OutsideAnomaly[];
  noStockIssues: NoStockIssue[];
  stoppedStock: StoppedStockRow[];
  stoppedNote: string;
  movementNote: string;
  previous: {
    source: string;
    countedAt: string;
    appsheet: string;
    previousSku: number;
    previousQty: number;
    previousBook: number;
    overlapSku: number;
    onlyPrevious: number;
    onlyCurrent: number;
    previousUncountedNow: number;
    bothCountedSku: number;
    bothPreviousQty: number;
    bothCurrentQty: number;
    bothDelta: number;
    sameSku: number;
    currentHigherSku: number;
    currentHigherQty: number;
    currentLowerSku: number;
    currentLowerQty: number;
    zeroRule: string;
    rows: PreviousCompareRow[];
  };
  remaining: {
    byAction: { action: RemainingAction['action']; sku: number; gapQty: number; value: number }[];
    lines: RemainingAction[];
  };
};

function upper(ma: string): string {
  return String(ma || '').trim().toUpperCase();
}

function liveQty(map: LiveStockMap, maHang: string, dvt: string): number | null {
  const key = stockKey(maHang, dvt);
  if (map.has(key)) return Number(map.get(key)) || 0;
  const wantMa = upper(maHang);
  const wantUnit = dvt.trim().toLowerCase();
  let sum = 0;
  let found = false;
  for (const [k, v] of map) {
    const [ma, unit] = k.split('|');
    if (upper(ma || '') === wantMa && (!wantUnit || (unit || '') === wantUnit)) {
      sum += Number(v) || 0;
      found = true;
    }
  }
  return found ? sum : null;
}

function liveAny(map: LiveStockMap, maHang: string): number {
  const want = upper(maHang);
  let sum = 0;
  for (const [k, v] of map) {
    const ma = k.split('|')[0] || '';
    if (upper(ma) === want) sum += Number(v) || 0;
  }
  return sum;
}

function priceOf(catalog: Map<string, CatalogPrice>, ma: string): CatalogPrice | undefined {
  return catalog.get(ma) || catalog.get(upper(ma)) || catalog.get(ma.trim());
}

function countedQty(row: Q7ReportLine, sold?: Map<string, number>): number | null {
  if (!row.daKiem || row.slThucTe == null || !Number.isFinite(row.slThucTe)) return null;
  const sell = sold?.get(row.maHang.trim()) || sold?.get(upper(row.maHang)) || 0;
  return Number(row.slThucTe) - sell;
}

export function priceSourceOf(p: {
  cost_price?: number | string | null;
  average_cost?: number | string | null;
  last_purchase_price?: number | string | null;
  price?: number | string | null;
}): { unitPrice: number | null; source: PriceSource } {
  const fields: [PriceSource, number | string | null | undefined][] = [
    ['cost', p.cost_price],
    ['average', p.average_cost],
    ['purchase', p.last_purchase_price],
    ['sale', p.price],
  ];
  for (const [source, raw] of fields) {
    const n = raw == null || raw === '' ? 0 : Number(raw);
    if (Number.isFinite(n) && n > 0) return { unitPrice: n, source };
  }
  return { unitPrice: null, source: 'none' };
}

export function buildQ7Followup(input: {
  stores: StoreCountInput[];
  q7: StoreCountInput;
  catalog: Map<string, CatalogPrice>;
  outside: OutsideCountRow[];
  moves: PostedMove[];
  lastCountAt: Map<string, string>;
  stoppedStock: StoppedStockRow[];
  bookByStoreMa: Map<string, number>;
  liveByWh: Map<string, LiveStockMap>;
}): Q7Followup {
  const catalog = input.catalog;
  let withCost = 0;
  let withAverage = 0;
  let withPurchase = 0;
  let withSale = 0;
  const uniqueCatalog = new Set(catalog.values());
  for (const p of uniqueCatalog) {
    if ((p.costPrice || 0) > 0) withCost += 1;
    if ((p.averageCost || 0) > 0) withAverage += 1;
    if ((p.lastPurchasePrice || 0) > 0) withPurchase += 1;
    if ((p.salePrice || 0) > 0) withSale += 1;
  }
  const usedSource =
    withCost + withAverage + withPurchase === 0
      ? 'giá bán'
      : 'giá vốn nếu có, không thì giá bán';

  const allStores = [...input.stores, input.q7];
  const inventory: InventoryValueRow[] = allStores.map((store) => {
    let inSku = 0;
    let inQty = 0;
    let inValue = 0;
    let inNoPriceSku = 0;
    let inNoPriceQty = 0;
    for (const row of store.rows) {
      if (row.ngoaiDanhMuc || !row.daKiem || row.slThucTe == null) continue;
      const qty = Number(row.slThucTe) || 0;
      inSku += 1;
      inQty += qty;
      const price = priceOf(catalog, row.maHang)?.unitPrice ?? null;
      if (price && price > 0) inValue += qty * price;
      else {
        inNoPriceSku += 1;
        inNoPriceQty += qty;
      }
    }
    const outs = input.outside.filter((o) => o.sessionId === store.sessionId);
    let outQty = 0;
    let outValue = 0;
    let outNoPriceLines = 0;
    let outNoPriceQty = 0;
    for (const o of outs) {
      outQty += o.qty;
      if (o.price != null && o.price > 0) outValue += o.qty * o.price;
      else {
        outNoPriceLines += 1;
        outNoPriceQty += o.qty;
      }
    }
    return {
      storeShort: store.storeShort,
      sessionId: store.sessionId,
      inSku,
      inQty,
      inValue,
      inNoPriceSku,
      inNoPriceQty,
      outLines: outs.length,
      outQty,
      outValue,
      outNoPriceLines,
      outNoPriceQty,
      totalValue: inValue + outValue,
      priceSource: usedSource,
    };
  });

  const medicalLines: MedicalLine[] = [];
  for (const store of allStores) {
    for (const row of store.rows) {
      if (row.ngoaiDanhMuc || !row.daKiem) continue;
      const industry = priceOf(catalog, row.maHang)?.skuIndustry;
      if (!isMedicalSupply(row.maHang, industry)) continue;
      const counted = countedQty(row, store.surplusSold);
      if (counted == null) continue;
      const book = Number(row.slHeThong) || 0;
      const chenh = counted - book;
      if (Math.abs(chenh) <= EPS) continue;
      const price = priceOf(catalog, row.maHang)?.unitPrice ?? null;
      medicalLines.push({
        storeShort: store.storeShort,
        sessionId: store.sessionId,
        maHang: row.maHang,
        tenHang: row.tenHang,
        dvt: row.dvt,
        book,
        counted,
        chenh,
        price,
        value: price && price > 0 ? chenh * price : 0,
      });
    }
  }
  const medicalByStore = allStores.map((store) => {
    const mine = medicalLines.filter((l) => l.sessionId === store.sessionId);
    return {
      storeShort: store.storeShort,
      sessionId: store.sessionId,
      sku: mine.length,
      surplusQty: mine.filter((l) => l.chenh > EPS).reduce((s, l) => s + l.chenh, 0),
      shortageQty: mine.filter((l) => l.chenh < -EPS).reduce((s, l) => s + l.chenh, 0),
      netValue: mine.reduce((s, l) => s + l.value, 0),
    };
  });

  const outsideByStore = allStores.map((store) => {
    const outs = input.outside.filter((o) => o.sessionId === store.sessionId);
    const sku = new Set(outs.map((o) => o.maHang || o.ten)).size;
    return {
      storeShort: store.storeShort,
      lines: outs.length,
      sku,
      qty: outs.reduce((s, o) => s + o.qty, 0),
      storedValue: outs.reduce((s, o) => s + (o.price && o.price > 0 ? o.qty * o.price : 0), 0),
      noPriceLines: outs.filter((o) => o.price == null || o.price <= 0).length,
      noPriceQty: outs.filter((o) => o.price == null || o.price <= 0).reduce((s, o) => s + o.qty, 0),
      priceUnder1000Lines: outs.filter((o) => o.price != null && o.price > 0 && o.price < 1000).length,
      priceUnder1000Value: outs
        .filter((o) => o.price != null && o.price > 0 && o.price < 1000)
        .reduce((s, o) => s + o.qty * (o.price || 0), 0),
    };
  });

  const priceTen: PriceTenRow[] = input.outside
    .filter((o) => o.price === 10)
    .map((o) => ({
      countId: o.id,
      storeShort: o.storeShort,
      maHang: o.maVach || o.maHang,
      ten: o.ten,
      qty: o.qty,
      storedPrice: 10,
      storedValue: o.qty * 10,
      likelyPrice: 10000,
      likelyValue: o.qty * 10000,
      location: o.location,
      userName: o.userName,
      countedAt: o.countedAt,
    }));

  const outsideAnomalies: OutsideAnomaly[] = input.outside
    .filter((o) => o.qty >= 1000 || (o.price != null && o.price > 0 && o.price < 1000) || o.price === 10)
    .map((o) => ({
      storeShort: o.storeShort,
      maHang: o.maHang,
      ten: o.ten,
      qty: o.qty,
      price: o.price,
      value: o.price && o.price > 0 ? o.qty * o.price : 0,
      note:
        o.price === 10
          ? 'Giá lưu đúng 10. Khả năng đã định 10.000. Không sửa.'
          : o.qty >= 1000
            ? 'Số lượng ngoài danh mục rất lớn, có thể nhập nhầm số lượng với đơn giá. Không sửa.'
            : 'Đơn giá lưu dưới 1.000. Giữ nguyên giá đã lưu, không nhân 1.000.',
    }));

  const sessionWarehouses = new Set(allStores.map((s) => s.warehouseCode));
  const noStockIssues: NoStockIssue[] = [];
  for (const move of input.moves) {
    if (move.qty >= BAD_ORDER_QTY) continue;
    const store = allStores.find((s) => s.warehouseCode === move.sourceCode);
    if (store) {
      if (store.stockTakenAt && move.postedAt < store.stockTakenAt) continue;
      const bookKey = `${store.sessionId}|${upper(move.maHang)}`;
      const book = input.bookByStoreMa.has(bookKey) ? input.bookByStoreMa.get(bookKey)! : null;
      const live = liveAny(store.live, move.maHang);
      if ((book == null || book <= EPS) && live <= EPS) {
        noStockIssues.push({
          storeShort: store.storeShort,
          warehouseCode: store.warehouseCode,
          orderCode: move.orderCode,
          orderKind: move.orderKind,
          postedAt: move.postedAt,
          maHang: move.maHang,
          tenHang: move.tenHang,
          qty: move.qty,
          book,
          live,
          note: 'Xuất sau ngày lấy tồn, tồn phần mềm kỳ kiểm trống hoặc 0, tồn hiện tại 0.',
        });
      }
    } else if (!sessionWarehouses.has(move.sourceCode) && move.postedAt >= '2026-12-03') {
      const liveMap = input.liveByWh.get(move.sourceCode);
      const live = liveMap ? liveAny(liveMap, move.maHang) : 0;
      if (live <= EPS) {
        noStockIssues.push({
          storeShort: move.sourceCode,
          warehouseCode: move.sourceCode,
          orderCode: move.orderCode,
          orderKind: move.orderKind,
          postedAt: move.postedAt,
          maHang: move.maHang,
          tenHang: move.tenHang,
          qty: move.qty,
          book: null,
          live,
          note: 'Kho xuất chưa có đợt kiểm kê. Tồn hiện tại của kho xuất đang 0.',
        });
      }
    }
  }

  const stoppedStock = input.stoppedStock.filter((r) => Math.abs(r.qty) > EPS);
  const stoppedNote =
    'Không có nhật ký nhập kho tháng 12 trong database (stock_in_transactions trống). ' +
    'Vì vậy không chứng minh được một phiếu nhập tháng 12 đã ghi vào mã ngừng theo dõi. ' +
    'Danh sách dưới đây là tồn hiện tại còn nằm trên mã ngừng theo dõi hoặc Ngừng theo dõi trên danh sách hàng hóa. ' +
    'Đề xuất chỉ để duyệt: không nhập tiếp vào mã ngừng; sau khi duyệt thì chuyển số lượng sang mã thay thế đang theo dõi. Chưa sửa.';

  const branchFrozen = input.stores.every((s) => true);
  void branchFrozen;
  const movementNote =
    'sales_stock_runs = 0 nên file bán hàng POS chưa được áp vào tồn đợt. ' +
    'Tồn phần mềm chi nhánh trên stock_on_hand dừng từ 21/12/2026, trong khi đơn nội bộ vẫn ghi nhận sau ngày đó. ' +
    'Tồn Q7 được cập nhật đến 24/12/2026. Phương án dùng số đã kiểm so với tồn phần mềm kỳ kiểm, và chỉ dùng tồn hiện tại để giới hạn số chuyển.';

  const prevRows = previousCount.rows as {
    maHang: string;
    tenHang: string;
    dvt: string;
    counted: number;
    book: number;
    price: number | null;
  }[];
  const prevByMa = new Map(prevRows.map((r) => [upper(r.maHang), r]));
  const currentIn = input.q7.rows.filter((r) => !r.ngoaiDanhMuc);
  const currentByMa = new Map(currentIn.map((r) => [upper(r.maHang), r]));
  const compareRows: PreviousCompareRow[] = [];
  const keys = new Set([...prevByMa.keys(), ...currentByMa.keys()]);
  for (const key of keys) {
    const prev = prevByMa.get(key);
    const cur = currentByMa.get(key);
    const currentCounted = cur?.daKiem && cur.slThucTe != null ? Number(cur.slThucTe) : null;
    let status: PreviousCompareRow['status'] = 'ca_hai';
    if (prev && !cur) status = 'chi_truoc';
    else if (!prev && cur) status = 'chi_nay';
    else if (prev && cur && currentCounted == null) status = 'truoc_chua_kiem_nay';
    const delta =
      prev && currentCounted != null ? currentCounted - Number(prev.counted || 0) : null;
    compareRows.push({
      maHang: cur?.maHang || prev?.maHang || key,
      tenHang: cur?.tenHang || prev?.tenHang || '',
      previousCounted: prev ? Number(prev.counted || 0) : null,
      previousBook: prev ? Number(prev.book || 0) : null,
      currentCounted,
      currentBook: cur ? Number(cur.slHeThong) || 0 : null,
      delta,
      status,
    });
  }
  const both = compareRows.filter((r) => r.previousCounted != null && r.currentCounted != null);
  const previous: Q7Followup['previous'] = {
    source: previousCount.source,
    countedAt: previousCount.countedAt,
    appsheet:
      'AppSheet KiểmKêQ7-433451757 không đọc được: trang AppDef chuyển sang đăng nhập. Không dùng số AppSheet.',
    previousSku: prevRows.length,
    previousQty: prevRows.reduce((s, r) => s + Number(r.counted || 0), 0),
    previousBook: prevRows.reduce((s, r) => s + Number(r.book || 0), 0),
    overlapSku: compareRows.filter((r) => r.previousCounted != null && r.currentBook != null).length,
    onlyPrevious: compareRows.filter((r) => r.status === 'chi_truoc').length,
    onlyCurrent: compareRows.filter((r) => r.status === 'chi_nay').length,
    previousUncountedNow: compareRows.filter((r) => r.status === 'truoc_chua_kiem_nay').length,
    bothCountedSku: both.length,
    bothPreviousQty: both.reduce((s, r) => s + (r.previousCounted || 0), 0),
    bothCurrentQty: both.reduce((s, r) => s + (r.currentCounted || 0), 0),
    bothDelta: both.reduce((s, r) => s + (r.delta || 0), 0),
    sameSku: both.filter((r) => Math.abs(r.delta || 0) <= EPS).length,
    currentHigherSku: both.filter((r) => (r.delta || 0) > EPS).length,
    currentHigherQty: both.filter((r) => (r.delta || 0) > EPS).reduce((s, r) => s + (r.delta || 0), 0),
    currentLowerSku: both.filter((r) => (r.delta || 0) < -EPS).length,
    currentLowerQty: both.filter((r) => (r.delta || 0) < -EPS).reduce((s, r) => s + (r.delta || 0), 0),
    zeroRule:
      'Lần kiểm trước trên sheet ghi Kiemke = 0 như một lần đã kiểm. Báo cáo hiện tại để trống mã chưa kiểm. Hai cách này không được coi là cùng một trạng thái.',
    rows: compareRows.sort((a, b) => Math.abs(b.delta || 0) - Math.abs(a.delta || 0)),
  };

  const remainingLines: RemainingAction[] = [];
  for (const row of input.q7.rows) {
    if (row.ngoaiDanhMuc) continue;
    const industry = priceOf(catalog, row.maHang)?.skuIndustry;
    const medical = isMedicalSupply(row.maHang, industry);
    const price = priceOf(catalog, row.maHang)?.unitPrice ?? null;
    const live = liveQty(input.q7.live, row.maHang, row.dvt);
    const book = Number(row.slHeThong) || 0;
    if (!row.daKiem || row.slThucTe == null) {
      if (Math.abs(book) <= EPS && (live == null || Math.abs(live) <= EPS)) continue;
      remainingLines.push({
        maHang: row.maHang,
        tenHang: row.tenHang,
        dvt: row.dvt,
        counted: null,
        book,
        live,
        issuedAfter: 0,
        receivedAfter: 0,
        physicalEst: null,
        gap: null,
        action: 'kiem_tiep',
        price,
        value: 0,
        note: 'Q7 chưa kiểm. Không đưa vào hóa đơn hay giảm tồn.',
      });
      continue;
    }
    const counted = Number(row.slThucTe) || 0;
    const lastAt = input.lastCountAt.get(`${input.q7.sessionId}|${upper(row.maHang)}`) || input.q7.stockTakenAt || '';
    let issuedAfter = 0;
    let receivedAfter = 0;
    for (const move of input.moves) {
      if (move.qty >= BAD_ORDER_QTY) continue;
      if (upper(move.maHang) !== upper(row.maHang)) continue;
      if (lastAt && move.postedAt < lastAt) continue;
      if (move.sourceCode === input.q7.warehouseCode) issuedAfter += move.qty;
      if (move.destCode === input.q7.warehouseCode) receivedAfter += move.qty;
    }
    const physicalEst = counted - issuedAfter + receivedAfter;
    const bookNow = live == null ? book : live;
    const gap = physicalEst - bookNow;
    let action: RemainingAction['action'] = 'khop';
    let note = 'Số thực ước tính khớp tồn hiện tại.';
    if (medical) {
      action = 'misa_vat_tu';
      note = 'Vật tư y tế. Không điều chuyển. Điều chỉnh MISA theo số đã kiểm.';
    } else if (gap > EPS) {
      action = 'hoa_don_nhap';
      note = 'Thực tế cao hơn tồn hệ thống. Cần hóa đơn nhập. Không tăng tồn phần mềm khi chưa có hóa đơn.';
    } else if (gap < -EPS && issuedAfter > EPS) {
      action = 'hoa_don_xuat';
      note = `Thiếu sau khi trừ xuất ${issuedAfter}. Đối chiếu hóa đơn hoặc đơn xuất đã ghi.`;
    } else if (gap < -EPS) {
      action = 'giam_ton';
      note = 'Thiếu và không thấy đơn xuất Q7 sau lần kiểm. Đề xuất giảm tồn hệ thống.';
    }
    remainingLines.push({
      maHang: row.maHang,
      tenHang: row.tenHang,
      dvt: row.dvt,
      counted,
      book,
      live,
      issuedAfter,
      receivedAfter,
      physicalEst,
      gap,
      action,
      price,
      value: price && price > 0 && gap != null ? Math.abs(gap) * price : 0,
      note,
    });
  }

  const actions: RemainingAction['action'][] = [
    'hoa_don_nhap',
    'hoa_don_xuat',
    'giam_ton',
    'misa_vat_tu',
    'kiem_tiep',
    'khop',
  ];
  const byAction = actions.map((action) => {
    const mine = remainingLines.filter((l) => l.action === action);
    return {
      action,
      sku: mine.length,
      gapQty: mine.reduce((s, l) => s + (l.gap || 0), 0),
      value: mine.reduce((s, l) => s + l.value, 0),
    };
  });

  return {
    priceRule: PRICE_VALUE_RULE,
    medicalRule: MEDICAL_SUPPLY_RULE,
    remainingRule: REMAINING_ACTION_RULE,
    priceCatalog: {
      products: uniqueCatalog.size,
      withCost,
      withAverage,
      withPurchase,
      withSale,
      usedSource,
    },
    inventory,
    inventoryTotals: {
      inValue: inventory.reduce((s, r) => s + r.inValue, 0),
      outValue: inventory.reduce((s, r) => s + r.outValue, 0),
      totalValue: inventory.reduce((s, r) => s + r.totalValue, 0),
      inNoPriceSku: inventory.reduce((s, r) => s + r.inNoPriceSku, 0),
      outNoPriceLines: inventory.reduce((s, r) => s + r.outNoPriceLines, 0),
    },
    medical: { lines: medicalLines, byStore: medicalByStore },
    outside: {
      byStore: outsideByStore,
      totals: {
        lines: outsideByStore.reduce((s, r) => s + r.lines, 0),
        qty: outsideByStore.reduce((s, r) => s + r.qty, 0),
        storedValue: outsideByStore.reduce((s, r) => s + r.storedValue, 0),
        noPriceLines: outsideByStore.reduce((s, r) => s + r.noPriceLines, 0),
      },
    },
    priceTen,
    outsideAnomalies,
    noStockIssues,
    stoppedStock,
    stoppedNote,
    movementNote,
    previous,
    remaining: { byAction, lines: remainingLines },
  };
}

export function buildFollowupWorkbookSheets(follow: Q7Followup, plan: Q7DiscrepancyPlan) {
  return {
    GiaTriThucTe: follow.inventory.map((r) => ({
      Kho: r.storeShort,
      'Đợt': r.sessionId,
      'Mã trong DM đã kiểm': r.inSku,
      'SL trong DM': r.inQty,
      'Giá trị trong DM': Math.round(r.inValue),
      'Mã trong DM chưa giá': r.inNoPriceSku,
      'SL trong DM chưa giá': r.inNoPriceQty,
      'Dòng ngoài DM': r.outLines,
      'SL ngoài DM': r.outQty,
      'Giá trị ngoài DM đã lưu': Math.round(r.outValue),
      'Dòng ngoài DM chưa giá': r.outNoPriceLines,
      'Tổng giá trị thực tế': Math.round(r.totalValue),
      'Nguồn giá': r.priceSource,
    })),
    VatTuMisa: follow.medical.lines.map((l) => ({
      Kho: l.storeShort,
      'Mã hàng': l.maHang,
      'Tên hàng': l.tenHang,
      ĐVT: l.dvt,
      'Tồn phần mềm': l.book,
      'Đã kiểm': l.counted,
      'Chênh': l.chenh,
      'Đơn giá': l.price ?? '',
      'Giá trị chênh': Math.round(l.value),
      'Việc': 'Điều chỉnh MISA, không điều chuyển',
    })),
    NgoaiDanhMuc: follow.outside.byStore,
    Gia10: follow.priceTen,
    KhongTon: follow.noStockIssues,
    MaNgung: follow.stoppedStock,
    KiemTruoc: follow.previous.rows.map((r) => ({
      'Mã hàng': r.maHang,
      'Tên hàng': r.tenHang,
      'Kiểm trước': r.previousCounted ?? '',
      'Tồn phần mềm trước': r.previousBook ?? '',
      'Kiểm nay': r.currentCounted ?? '',
      'Tồn phần mềm nay': r.currentBook ?? '',
      'Lệch kiểm': r.delta ?? '',
      'Trạng thái': r.status,
    })),
    ViecConLaiQ7: follow.remaining.lines
      .filter((l) => l.action !== 'khop')
      .map((l) => ({
        'Mã hàng': l.maHang,
        'Tên hàng': l.tenHang,
        'Đã kiểm': l.counted ?? '',
        'Tồn hiện tại': l.live ?? '',
        'Xuất sau kiểm': l.issuedAfter,
        'Nhập sau kiểm': l.receivedAfter,
        'Thực ước tính': l.physicalEst ?? '',
        'Chênh': l.gap ?? '',
        Việc: l.action,
        'Ghi chú': l.note,
      })),
    DieuChuyen: plan.lines.length,
  };
}
