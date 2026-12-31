/**
 * Smoke quy tắc điều chuyển Q7 theo tồn phần mềm. Không gọi database.
 * Chạy: npx tsx scripts/smoke-q7-discrepancy.ts
 */
import { STORE_LIST } from '../lib/stores';
import { isMedicalSupply } from '../lib/medical-supply';
import { MATCH_RULE, buildQ7DiscrepancyPlan, stockKey, type LiveStockMap } from '../lib/q7-discrepancy';
import { buildQ7Followup, priceSourceOf, type CatalogPrice } from '../lib/q7-followup';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

const q7 = STORE_LIST.find((s) => s.code === 'KHODDKD0007')!;
const ph = STORE_LIST.find((s) => s.code === 'KHODDKD0003')!;
const q8 = STORE_LIST.find((s) => s.code === 'KHODDKD0002')!;

function live(entries: [string, string, number][]): LiveStockMap {
  const map: LiveStockMap = new Map();
  for (const [ma, dvt, qty] of entries) map.set(stockKey(ma, dvt), qty);
  return map;
}

assert(!MATCH_RULE.includes('số đã kiểm Q7 nếu mã đã kiểm'), 'quy tắc không còn cắt theo số kiểm Q7');
assert(MATCH_RULE.includes('tồn phần mềm Q7'), 'quy tắc lấy số từ tồn phần mềm Q7');

const example = buildQ7DiscrepancyPlan(
  [
    {
      store: ph,
      warehouseCode: 'PH',
      sessionId: 8,
      sessionStatus: 'closed',
      live: live([['SKU-EX', 'Gói', 10]]),
      surplusSold: new Map(),
      rows: [{ maHang: 'SKU-EX', tenHang: 'Ex', dvt: 'Gói', slHeThong: 10, slThucTe: 14, daKiem: true, ngoaiDanhMuc: false }],
    },
  ],
  {
    sessionId: 13,
    sessionStatus: 'open',
    live: live([['SKU-EX', 'Gói', 10]]),
    rows: [{ maHang: 'SKU-EX', tenHang: 'Ex', dvt: 'Gói', slHeThong: 10, slThucTe: 2, daKiem: true, ngoaiDanhMuc: false }],
  },
  new Map([['SKU-EX', 1000]])
);
const exampleLine = example.lines.find((l) => l.maHang === 'SKU-EX')!;
assert(exampleLine.chenh === 4, 'ví dụ: chi nhánh dư 4');
assert(exampleLine.q7Counted === 2, 'ví dụ: Q7 kiểm 2');
assert(exampleLine.q7Live === 10, 'ví dụ: tồn phần mềm Q7 10');
assert(exampleLine.qtyQ7ToCn === 4, 'ví dụ: chuyển 4 dù Q7 chỉ kiểm 2');
assert(exampleLine.conLai === 0, 'ví dụ: chi nhánh khớp sau khi chuyển 4');
const exampleAdjust = example.q7Adjust.lines.find((l) => l.maHang === 'SKU-EX')!;
assert(exampleAdjust.softwareAfter === 6, 'ví dụ: tồn phần mềm Q7 còn 6 sau khi chuyển 4');
assert(exampleAdjust.counted === 2, 'ví dụ: số kiểm Q7 vẫn 2');
assert(exampleAdjust.action === 'giam_so' && exampleAdjust.adjustQty === 4, 'ví dụ: giảm tồn phần mềm Q7 4 cho khớp số kiểm');

const plan = buildQ7DiscrepancyPlan(
  [
    {
      store: ph,
      warehouseCode: 'PH',
      sessionId: 8,
      sessionStatus: 'closed',
      live: live([
        ['SKU-A', 'Gói', 4],
        ['SKU-B', 'Gói', 4],
      ]),
      surplusSold: new Map(),
      rows: [
        { maHang: 'SKU-A', tenHang: 'A', dvt: 'Gói', slHeThong: 10, slThucTe: 14, daKiem: true, ngoaiDanhMuc: false },
        { maHang: 'SKU-B', tenHang: 'B', dvt: 'Gói', slHeThong: 8, slThucTe: 3, daKiem: true, ngoaiDanhMuc: false },
        { maHang: 'SKU-C', tenHang: 'C', dvt: 'Gói', slHeThong: 5, slThucTe: null, daKiem: false, ngoaiDanhMuc: false },
        { maHang: 'HVTTEST', tenHang: 'Gạc', dvt: 'Gói', slHeThong: 10, slThucTe: 2, daKiem: true, ngoaiDanhMuc: false },
      ],
    },
    {
      store: q8,
      warehouseCode: 'Q8',
      sessionId: 9,
      sessionStatus: 'closed',
      live: live([['SKU-A', 'Gói', 20]]),
      surplusSold: new Map([['SKU-A', 1]]),
      rows: [
        { maHang: 'SKU-A', tenHang: 'A', dvt: 'Gói', slHeThong: 10, slThucTe: 13, daKiem: true, ngoaiDanhMuc: false },
      ],
    },
  ],
  {
    sessionId: 13,
    sessionStatus: 'open',
    live: live([
      ['SKU-A', 'Gói', 5],
      ['SKU-B', 'Gói', 40],
    ]),
    rows: [
      { maHang: 'SKU-A', tenHang: 'A', dvt: 'Gói', slHeThong: 6, slThucTe: 2, daKiem: true, ngoaiDanhMuc: false },
      { maHang: 'SKU-B', tenHang: 'B', dvt: 'Gói', slHeThong: 40, slThucTe: 40, daKiem: true, ngoaiDanhMuc: false },
    ],
  },
  new Map([
    ['SKU-A', 1000],
    ['SKU-B', 2000],
    ['HVTTEST', 500],
  ]),
  new Map([['HVTTEST', 'VT']])
);

const phA = plan.lines.find((l) => l.storeShort === ph.short && l.maHang === 'SKU-A')!;
const q8A = plan.lines.find((l) => l.storeShort === q8.short && l.maHang === 'SKU-A')!;
const phB = plan.lines.find((l) => l.maHang === 'SKU-B')!;

assert(phA.chenh === 4, 'PH SKU-A chênh 4');
assert(q8A.chenh === 2, 'Q8 SKU-A đã trừ bán dư 1');
assert(phA.q7Counted === 2, 'Q7 kiểm SKU-A = 2, không dùng để cắt số chuyển');
assert(phA.q7Ship === 5, 'chia theo tồn phần mềm Q7 hiện tại 5');
assert(phA.qtyQ7ToCn === 4, 'PH nhận đủ vì lệch lớn hơn và tồn phần mềm Q7 đủ');
assert(q8A.qtyQ7ToCn === 1, 'Q8 nhận phần tồn phần mềm Q7 còn lại');
assert(q8A.conLai === 1, 'Q8 còn 1 vì tồn phần mềm Q7 chỉ 5');
assert(q8A.note.includes('Tồn phần mềm Q7 không đủ'), 'báo khi tồn phần mềm Q7 không đủ phần dư');
assert(phB.qtyCnToQ7 === 4, 'CN→Q7 không vượt tồn CN hiện tại 4');
assert(phB.conLai === -1, 'còn thiếu 1 vì CN chỉ còn 4');
assert(!plan.lines.some((l) => l.maHang === 'SKU-C'), 'mã chưa kiểm không vào phương án');
assert(plan.totals.q7ToCnQty === 5, 'tổng Q7→CN = tồn phần mềm Q7 chuyển được');
assert(isMedicalSupply('HVTTEST', 'VT'), 'HVT là vật tư');
assert(!isMedicalSupply('TLP1007', 'VS'), 'hàng hóa không phải vật tư');
assert(!plan.lines.some((l) => l.maHang === 'HVTTEST'), 'vật tư không vào điều chuyển');
assert(!plan.q7Adjust.lines.some((l) => l.maHang === 'HVTTEST'), 'vật tư không vào phương án điều chỉnh chuyển kho');
assert(priceSourceOf({ cost_price: 0, average_cost: 0, last_purchase_price: 0, price: 1500 }).source === 'sale', 'dùng giá bán khi vốn trống');

const adjA = plan.q7Adjust.lines.find((l) => l.maHang === 'SKU-A')!;
assert(adjA.softwareBefore === 5, 'SKU-A tồn phần mềm Q7 trước chuyển = 5');
assert(adjA.qtyOut === 5, 'SKU-A chuyển hết tồn phần mềm Q7');
assert(adjA.softwareAfter === 0, 'SKU-A tồn phần mềm Q7 còn 0');
assert(adjA.counted === 2, 'SKU-A Q7 kiểm 2');
assert(adjA.action === 'tang_so' && adjA.adjustQty === 2, 'SKU-A tăng tồn phần mềm Q7 2 cho khớp số kiểm');

const adjB = plan.q7Adjust.lines.find((l) => l.maHang === 'SKU-B')!;
assert(adjB.qtyIn === 4, 'SKU-B chi nhánh chuyển về 4');
assert(adjB.softwareAfter === 44, 'SKU-B tồn phần mềm Q7 còn 44');
assert(adjB.action === 'giam_so' && adjB.adjustQty === 4, 'SKU-B giảm tồn phần mềm Q7 4 cho khớp số kiểm 40');

const catalog = new Map<string, CatalogPrice>([
  ['SKU-A', { unitPrice: 1000, source: 'sale', skuIndustry: 'VS', costPrice: 0, averageCost: 0, lastPurchasePrice: 0, salePrice: 1000 }],
  ['SKU-B', { unitPrice: 2000, source: 'sale', skuIndustry: 'VS', costPrice: 0, averageCost: 0, lastPurchasePrice: 0, salePrice: 2000 }],
  ['HVTTEST', { unitPrice: 500, source: 'sale', skuIndustry: 'VT', costPrice: 0, averageCost: 0, lastPurchasePrice: 0, salePrice: 500 }],
]);
const follow = buildQ7Followup({
  stores: [
    {
      storeShort: ph.short,
      warehouseCode: 'PH',
      sessionId: 8,
      stockTakenAt: '2026-12-03',
      live: live([['SKU-A', 'Gói', 4]]),
      rows: [
        { maHang: 'SKU-A', tenHang: 'A', dvt: 'Gói', slHeThong: 10, slThucTe: 14, daKiem: true, ngoaiDanhMuc: false },
        { maHang: 'SKU-B', tenHang: 'B', dvt: 'Gói', slHeThong: 8, slThucTe: 3, daKiem: true, ngoaiDanhMuc: false },
      ],
    },
  ],
  q7: {
    storeShort: q7.short,
    warehouseCode: 'Q7',
    sessionId: 13,
    stockTakenAt: '2026-12-21',
    live: live([['SKU-A', 'Gói', 5]]),
    rows: [{ maHang: 'SKU-A', tenHang: 'A', dvt: 'Gói', slHeThong: 6, slThucTe: 5, daKiem: true, ngoaiDanhMuc: false }],
  },
  catalog,
  outside: [
    {
      id: 1,
      sessionId: 13,
      storeShort: q7.short,
      maHang: 'NDM-1',
      maVach: '1',
      ten: 'Ngoài',
      dvt: 'Cái',
      qty: 2,
      price: 10000,
      location: '',
      userName: 'A',
      countedAt: '2026-12-22',
    },
    {
      id: 2,
      sessionId: 8,
      storeShort: ph.short,
      maHang: 'NDM-2',
      maVach: '',
      ten: 'Ngoài CN',
      dvt: 'Cái',
      qty: 3,
      price: null,
      location: '',
      userName: 'A',
      countedAt: '2026-12-04',
    },
  ],
  moves: [],
  lastCountAt: new Map(),
  stoppedStock: [],
  bookByStoreMa: new Map(),
  liveByWh: new Map(),
});
const phValue = follow.inventory.find((r) => r.sessionId === 8)!;
const q7Value = follow.inventory.find((r) => r.sessionId === 13)!;
assert(phValue.inValue === 14 * 1000 + 3 * 2000, 'giá trị PH = SL kiểm × giá bán');
assert(phValue.outNoPriceLines === 1 && phValue.outValue === 0, 'ngoài DM chi nhánh chưa giá');
assert(q7Value.outValue === 20000, 'ngoài DM Q7 dùng giá đã lưu');
assert(follow.priceCatalog.usedSource === 'giá bán', 'báo nguồn giá bán');
void q7;

console.log('smoke-q7-discrepancy ok');
