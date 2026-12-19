import { filterBienBanDetails, isBienBanMatchedRow } from '../lib/bien-ban-filter';
import { keepOrDefaultSessionId, sessionOptionsFromApi } from '../lib/session-options';

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

const rows = [
  {
    maHang: 'KHOP01',
    tenHang: 'Hàng khớp kho',
    tonHeThong: 10,
    tonThucTe: 10,
    chuaKiem: false,
    note: { nhomNguyenNhan: '', giaiTrinhCh: '' },
  },
  {
    maHang: 'LECH01',
    tenHang: 'Hàng lệch',
    tonHeThong: 4,
    tonThucTe: 6,
    chuaKiem: false,
    note: { nhomNguyenNhan: '', giaiTrinhCh: '' },
  },
  {
    maHang: 'CHUA01',
    tenHang: 'Hàng chưa kiểm',
    tonHeThong: 7,
    tonThucTe: 0,
    chuaKiem: true,
    note: { nhomNguyenNhan: '', giaiTrinhCh: 'Chưa kiểm — tính thiếu hàng (A=0)' },
  },
];

assert(isBienBanMatchedRow(rows[0]), 'KHOP01 is matched');
assert(!isBienBanMatchedRow(rows[1]), 'LECH01 is not matched');

const lechOnly = filterBienBanDetails(rows, { onlyLech: true, query: '' });
assert(
  lechOnly.map((r) => r.maHang).join(',') === 'LECH01,CHUA01',
  `default lệch hides khớp, got ${lechOnly.map((r) => r.maHang)}`
);

const searchKhop = filterBienBanDetails(rows, { onlyLech: true, query: 'khop01' });
assert(searchKhop.length === 1 && searchKhop[0].maHang === 'KHOP01', 'search finds khớp even when onlyLech');

const searchName = filterBienBanDetails(rows, { onlyLech: true, query: 'khớp kho' });
assert(searchName.length === 1 && searchName[0].maHang === 'KHOP01', 'search by name finds khớp');

const all = filterBienBanDetails(rows, { onlyLech: false, query: '' });
assert(all.length === 3, 'uncheck onlyLech shows khớp');

const sessions = sessionOptionsFromApi({
  current: { id: 12, name: 'Đợt mở' },
  past: [
    { id: 9, name: 'Đợt cũ', closedAt: '2026-12-01' },
    { id: 8, name: 'Đợt trước' },
  ],
});
assert(sessions.length === 3, 'lists open + all past');
assert(sessions[0].status === 'open' && sessions[1].id === 9, 'open first then past');
assert(keepOrDefaultSessionId(sessions, 8) === 8, 'keeps selected past period');
assert(keepOrDefaultSessionId(sessions, 99) === 12, 'falls back to first listed');
assert(sessionOptionsFromApi({ current: null, past: [{ id: 9, name: 'Đợt cũ' }] })[0].id === 9, 'past-only store');

console.log('smoke-bien-ban-khop-filter: ok');
