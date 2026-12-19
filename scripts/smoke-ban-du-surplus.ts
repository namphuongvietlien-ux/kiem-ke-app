/**
 * Smoke: nhận diện dư A>B (kể cả còn tồn sổ) + áp SL bán vào dòng MISA.
 * Chạy: npx tsx scripts/smoke-ban-du-surplus.ts
 */
import {
  applySurplusSalesToAdjustRows,
  applySurplusSalesToReportRows,
  buildSurplusSaleCandidates,
  isSurplusForSale,
  mergeSurplusSaleWorkspace,
  qtyBanOnSelect,
} from '../lib/surplus-sale';
import type { EnrichedReportRow } from '../lib/report-enrich';
import type { ExportReportRow } from '../lib/export-report';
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
    tenHang: 'Dư còn tồn sổ',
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
    slHeThong: 10,
    slThucTe: 8,
    chenhLech: -2,
    trangThai: 'Thiếu hàng',
    daKiem: true,
  },
  {
    ...base,
    maHang: 'A4',
    tenHang: 'Khớp',
    slHeThong: 2,
    slThucTe: 2,
    chenhLech: 0,
    trangThai: 'Khớp',
    daKiem: true,
  },
];

assert(isSurplusForSale(rows[0]), 'A1 A>B thiếu tồn');
assert(isSurplusForSale(rows[1]), 'A2 A>B còn tồn sổ phải vào danh sách');
assert(!isSurplusForSale(rows[2]), 'A3 thiếu hàng — không');
assert(!isSurplusForSale(rows[3]), 'A4 khớp — không');

const cands = buildSurplusSaleCandidates(rows);
assert(cands.length === 2, `expect 2 candidates, got ${cands.length}`);
assert(cands.every((c) => !c.selected && c.qtyBan === 0), 'mặc định chưa bán, qtyBan=0');
assert(cands.some((c) => c.maHang === 'A1' && c.thieuTon), 'A1 thiếu tồn');
assert(cands.some((c) => c.maHang === 'A2' && !c.thieuTon && c.chenhLech === 5), 'A2 còn tồn, dư=5');

assert(qtyBanOnSelect(5, 0) === 5, 'tick → mặc định = dư');
assert(qtyBanOnSelect(5, 2) === 2, 'giữ SL đã nhập');
const merged = mergeSurplusSaleWorkspace(cands, {
  lines: [
    { maHang: 'A1', qtyBan: 5, selected: true },
    { maHang: 'A2', qtyBan: 5, selected: false },
  ],
});
assert(merged.find((c) => c.maHang === 'A1')?.qtyBan === 5 && merged.find((c) => c.maHang === 'A1')?.selected, 'A1 đã bán');
assert(merged.find((c) => c.maHang === 'A2')?.qtyBan === 0 && !merged.find((c) => c.maHang === 'A2')?.selected, 'A2 chưa bán → 0');

const adjust: AdjustRow[] = [
  {
    id: '1',
    originalMaHang: 'A2',
    maHang: 'A2',
    maVach: '',
    tenHang: 'Dư còn tồn sổ',
    dvt: 'Cái',
    slHeThong: 3,
    slThucTe: 8,
    chenhLechKiemKe: 5,
    tonHienTai: 3,
    soLo: '',
    hanSuDung: '',
    userName: '',
    location: '',
    nguon: 'DB',
    excluded: false,
  },
];

const applied = applySurplusSalesToAdjustRows(adjust, [{ maHang: 'A2', qtyBan: 5, selected: true }]);
assert(applied.applied === 1 && applied.totalQty === 5, 'applied');
assert(applied.rows[0].chenhLechKiemKe === 0, `chenh 0 after sell surplus, got ${applied.rows[0].chenhLechKiemKe}`);
assert(applied.rows[0].slThucTe === 3, `SL xuất = tonHT(3)+0 = 3, got ${applied.rows[0].slThucTe}`);

const reportRows: ExportReportRow[] = [
  {
    maHang: 'A2',
    tenHang: 'Dư còn tồn sổ',
    dvt: 'Cái',
    slHeThong: 3,
    slThucTe: 8,
    chenhLech: 5,
    trangThai: 'Dư hàng',
    daKiem: true,
    ngoaiDanhMuc: false,
    soLanDem: 1,
    soNguoiDem: 1,
    ghiChu: '',
    tonLucChot: null,
    chenhLechSoVoiChot: null,
    canDemLai: true,
  },
];
const rep = applySurplusSalesToReportRows(reportRows, {
  lines: [{ maHang: 'A2', qtyBan: 5, selected: true }],
});
assert(rep.applied === 1, 'report applied');
assert(rep.rows[0].slThucTe === 3 && rep.rows[0].chenhLech === 0, 'report A after sell');
assert(rep.rows[0].trangThai === 'Khớp', `expect Khớp got ${rep.rows[0].trangThai}`);

console.log('OK smoke-ban-du-surplus (A>B + report apply)');
