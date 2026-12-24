/**
 * Smoke quy tắc chia tồn Q7 cho nhiều chi nhánh. Không gọi database.
 * Chạy: npx tsx scripts/smoke-q7-discrepancy.ts
 */
import { STORE_LIST } from '../lib/stores';
import { buildQ7DiscrepancyPlan, stockKey, type LiveStockMap } from '../lib/q7-discrepancy';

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
      { maHang: 'SKU-A', tenHang: 'A', dvt: 'Gói', slHeThong: 6, slThucTe: 5, daKiem: true, ngoaiDanhMuc: false },
      { maHang: 'SKU-B', tenHang: 'B', dvt: 'Gói', slHeThong: 40, slThucTe: 40, daKiem: true, ngoaiDanhMuc: false },
    ],
  },
  new Map([
    ['SKU-A', 1000],
    ['SKU-B', 2000],
  ])
);

const phA = plan.lines.find((l) => l.storeShort === ph.short && l.maHang === 'SKU-A')!;
const q8A = plan.lines.find((l) => l.storeShort === q8.short && l.maHang === 'SKU-A')!;
const phB = plan.lines.find((l) => l.maHang === 'SKU-B')!;

assert(phA.chenh === 4, 'PH SKU-A chênh 4');
assert(q8A.chenh === 2, 'Q8 SKU-A đã trừ bán dư 1');
assert(phA.qtyQ7ToCn === 4, 'PH nhận đủ vì lệch lớn hơn');
assert(q8A.qtyQ7ToCn === 1, 'Q8 nhận phần Q7 còn lại');
assert(q8A.conLai === 1, 'Q8 còn 1 vì Q7 chỉ xuất được 5');
assert(phB.qtyCnToQ7 === 4, 'CN→Q7 không vượt tồn CN hiện tại 4');
assert(phB.conLai === -1, 'còn thiếu 1 vì CN chỉ còn 4');
assert(!plan.lines.some((l) => l.maHang === 'SKU-C'), 'mã chưa kiểm không vào phương án');
assert(plan.totals.q7ToCnQty === 5, 'tổng Q7→CN = tồn Q7 xuất được');
void q7;

console.log('smoke-q7-discrepancy ok');
