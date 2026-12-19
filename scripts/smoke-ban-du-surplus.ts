/**
 * Smoke: nhận diện dư hàng thiếu tồn + áp SL bán vào dòng MISA.
 * Chạy: npx tsx scripts/smoke-ban-du-surplus.ts
 */
import {
  applySurplusSalesToAdjustRows,
  buildSurplusSaleCandidates,
  isDuHangThieuTon,
  mergeSurplusSaleWorkspace,
} from '../lib/surplus-sale';
import type { EnrichedReportRow } from '../lib/report-enrich';
import type { AdjustRow } from '../lib/misa-kiem-ke';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

const base = {
  dvt: 'Cái',
  soLanDem: 1,
  soNguoiDem: 1,
  ghiChu: '',
  tonLucChot: null,
  chenhLechSoVoiChot: null,
  canDemLai: false,
  nhom: '',
  giaVon: null,
  giaTriLech: null,
  categoryGroup: null,
  skuIndustry: null,
  productKind: 'hang_hoa' as const,
  ngoaiDanhMuc: false,
};

const rows: EnrichedReportRow[] = [
  {
    ...base,
    maHang: 'A1',
    tenHang: 'Dư thiếu tồn',
    slHeThong: 0,
    slThucTe: 5,
    chenhLech: 5,
    trangThai: 'Dư hàng',
    daKiem: true,
  },
  {
    ...base,
    maHang: 'A2',
    tenHang: 'Dư nhưng còn tồn sổ',
    slHeThong: 3,
    slThucTe: 8,
    chenhLech: 5,
    trangThai: 'Dư hàng',
    daKiem: true,
  },
  {
    ...base,
    maHang: 'A3',
    tenHang: 'Thiếu hàng',
    slHeThong: 0,
    slThucTe: 0,
    chenhLech: -2,
    trangThai: 'Thiếu hàng',
    daKiem: true,
  },
];

assert(isDuHangThieuTon(rows[0]), 'A1 phải là dư thiếu tồn');
assert(!isDuHangThieuTon(rows[1]), 'A2 có tồn sổ > 0 — không phải thiếu tồn');
assert(!isDuHangThieuTon(rows[2]), 'A3 thiếu hàng — không');

const cands = buildSurplusSaleCandidates(rows);
assert(cands.length === 1 && cands[0].maHang === 'A1', 'chỉ A1');
assert(cands[0].qtyBan === 5, 'mặc định SL bán = chênh');

const merged = mergeSurplusSaleWorkspace(cands, {
  lines: [{ maHang: 'A1', qtyBan: 3, selected: true, note: 'bán 3' }],
});
assert(merged[0].selected && merged[0].qtyBan === 3, 'merge workspace');

const adjust: AdjustRow[] = [
  {
    id: '1',
    originalMaHang: 'A1',
    maHang: 'A1',
    maVach: '',
    tenHang: 'Dư thiếu tồn',
    dvt: 'Cái',
    slHeThong: 0,
    slThucTe: 5,
    chenhLechKiemKe: 5,
    tonHienTai: 0,
    soLo: '',
    hanSuDung: '',
    userName: '',
    location: '',
    nguon: 'DB',
    excluded: false,
  },
];

const applied = applySurplusSalesToAdjustRows(adjust, [{ maHang: 'A1', qtyBan: 3, selected: true }]);
assert(applied.applied === 1 && applied.totalQty === 3, 'applied counts');
assert(applied.rows[0].chenhLechKiemKe === 2, `chenh còn 2, got ${applied.rows[0].chenhLechKiemKe}`);
assert(applied.rows[0].slThucTe === 2, `SL xuất = tonHT(0)+chenh(2)=2, got ${applied.rows[0].slThucTe}`);

console.log('OK smoke-ban-du-surplus');
