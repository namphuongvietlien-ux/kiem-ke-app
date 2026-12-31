/**
 * Smoke báo cáo kiểm đếm lại. Không gọi database.
 * Chạy: npx tsx scripts/smoke-recount-report.ts
 */
import {
  buildRecountReport,
  locationNorm,
  recountStatusLabel,
  type CountAuditInput,
  type RecountSkuInput,
  type RecountZoneInput,
} from '../lib/recount-report';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(locationNorm('L15') === 'l15', 'chuẩn hóa vị trí');
assert(locationNorm('Kệ pate') === 'kpate', 'bỏ ký tự không phải a-z0-9, giữ chữ không dấu nếu còn');
assert(recountStatusLabel('completed') === 'Đã hoàn thành kiểm lại', 'nhãn hoàn thành');
assert(recountStatusLabel('open') === 'Đang kiểm lại', 'nhãn đang kiểm');

const zones: RecountZoneInput[] = [
  {
    location: 'L15',
    status: 'completed',
    inSample: false,
    startedAt: '2026-12-15T18:00:00.000Z',
    startedBy: 'Sang',
    completedAt: '2026-12-15T18:26:00.000Z',
    completedBy: 'Sang',
    snapshotOriginalQty: 10,
    snapshotRecountQty: 10,
    snapshotMismatchCount: 0,
  },
  {
    location: 'M5',
    status: 'completed',
    inSample: true,
    startedAt: '2026-12-17T17:06:00.000Z',
    startedBy: 'Linh',
    completedAt: '2026-12-17T17:18:00.000Z',
    completedBy: 'Linh',
    snapshotOriginalQty: 19,
    snapshotRecountQty: 1845,
    snapshotMismatchCount: 15,
  },
  {
    location: 'K2',
    status: 'planned',
    inSample: true,
    startedAt: null,
    startedBy: null,
    completedAt: null,
    completedBy: null,
    snapshotOriginalQty: null,
    snapshotRecountQty: null,
    snapshotMismatchCount: null,
  },
];

const skus: RecountSkuInput[] = [
  {
    location: 'L15',
    maHang: 'AAA',
    tenHang: 'Hàng A',
    dvt: 'Cái',
    isOutside: false,
    firstQty: 10,
    recountQtyRaw: 10,
    recountQtyEffective: 10,
    hasAdminOverride: false,
  },
  {
    location: 'M5',
    maHang: 'TCN2022',
    tenHang: 'Hàng M5',
    dvt: 'Cái',
    isOutside: false,
    firstQty: 168,
    recountQtyRaw: 168,
    recountQtyEffective: 168,
    hasAdminOverride: false,
  },
];

const countEdits: CountAuditInput[] = [
  {
    id: 1,
    action: 'update',
    actor: 'Phuong',
    createdAt: '2026-12-15T17:00:00.000Z',
    maHang: 'AAA',
    locationBefore: 'L15',
    locationAfter: 'L15',
    qtyBefore: 9,
    qtyAfter: 10,
  },
  {
    id: 2,
    action: 'update',
    actor: 'Phuong',
    createdAt: '2026-12-17T17:26:00.000Z',
    maHang: 'TCN2022',
    locationBefore: 'M5',
    locationAfter: 'M5',
    qtyBefore: 128,
    qtyAfter: 168,
  },
];

const report = buildRecountReport({
  zones,
  skus,
  countEdits,
  overrideEdits: [
    {
      id: 9,
      action: 'update',
      actor: 'Phuong',
      createdAt: '2026-12-18T01:00:00.000Z',
      note: 'Đối chiếu lại',
      maHang: 'AAA',
      location: 'L15',
      recountQtyBefore: 10,
      recountQtyAfter: 11,
      actualStockBefore: null,
      actualStockAfter: 11,
    },
  ],
});

assert(report.zoneCount === 2, 'không đưa khu planned vào danh sách đã kiểm lại');
const l15 = report.zones.find((z) => z.location === 'L15')!;
assert(l15.skuCount === 1 && l15.matchCount === 1 && l15.mismatchCount === 0, 'L15 khớp');
assert(l15.firstQty === 10 && l15.recountQty === 10, 'L15 số lượng');
assert(!l15.recountUnusable, 'sửa trước khi kiểm lại không làm hỏng kết quả');

const m5 = report.zones.find((z) => z.location === 'M5')!;
assert(m5.recountUnusable, 'M5 bị đánh dấu vì số lần một sửa sau kiểm lại');
assert(m5.snapshotDiffers, 'M5 snapshot khác số hiện tại');

const m5sku = report.skus.find((s) => s.maHang === 'TCN2022')!;
assert(m5sku.recountUnusable, 'mã TCN2022 không còn dùng kết quả kiểm lại');
assert(m5sku.diff === 0, 'chênh lệch live = 0 nhưng vẫn đánh dấu');

const firstEdits = report.edits.filter((e) => e.kind === 'first_count');
assert(firstEdits.length === 1, 'chỉ lấy sửa lần một sau kiểm lại');
assert(firstEdits[0].qtyBefore === 128 && firstEdits[0].qtyAfter === 168, 'số trước/sau');
assert(firstEdits[0].actor === 'Phuong', 'người sửa');
assert(firstEdits[0].recountQty === 168, 'số kiểm lại liên quan');
assert(firstEdits[0].recountUnusable, 'cảnh báo kết quả không còn dùng được');
assert(firstEdits[0].kindLabel === 'Sửa số đếm lần một', 'nhãn sửa số lần một');

const override = report.edits.find((e) => e.kind === 'recount_override')!;
assert(override.qtyBefore === 10 && override.qtyAfter === 11, 'sửa số kiểm lại');
assert(!override.recountUnusable, 'sửa số kiểm lại không làm mất kết quả kiểm lại');

console.log('smoke-recount-report: ok');
