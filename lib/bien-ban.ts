import * as XLSX from 'xlsx';
import { openHtmlPrintWindow } from '@/lib/browser-export';
import type { ExportCountRow, ExportReportRow, ExportSessionInfo, ExportSummary } from '@/lib/export-report';

export type BienBanLine = {
  stt: number;
  maHang: string;
  tenHang: string;
  dvt: string;
  tonSo: number;
  thucTe: number | null;
  chenhLech: number | null;
  trangThai: string;
  nguoiKiem: string;
  viTriKiem: string;
  thoiGianKiem: string;
  soLanDem: number;
  ghiChu: string;
  ngoaiDanhMuc: boolean;
};

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

function uniqueJoin(values: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = v.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.join(', ');
}

/** Gom người kiểm / vị trí / khoảng thời gian từ chi tiết lượt đếm theo mã hàng. */
export function buildBienBanLines(rows: ExportReportRow[], counts: ExportCountRow[]): BienBanLine[] {
  type Agg = { users: string[]; locations: string[]; times: string[]; soLan: number };
  const byKey = new Map<string, Agg>();

  for (const c of counts) {
    const key = `${c.isOutside ? '1' : '0'}|${c.maHang}`;
    let agg = byKey.get(key);
    if (!agg) {
      agg = { users: [], locations: [], times: [], soLan: 0 };
      byKey.set(key, agg);
    }
    agg.soLan += 1;
    if (c.userName) agg.users.push(c.userName);
    if (c.location) agg.locations.push(c.location);
    if (c.time) agg.times.push(c.time);
  }

  return rows.map((r, i) => {
    const key = `${r.ngoaiDanhMuc ? '1' : '0'}|${r.maHang}`;
    const agg = byKey.get(key);
    const times = agg?.times || [];
    let thoiGian = '';
    if (times.length === 1) thoiGian = times[0];
    else if (times.length > 1) thoiGian = `${times[0]} → ${times[times.length - 1]}`;

    return {
      stt: i + 1,
      maHang: r.maHang,
      tenHang: r.tenHang,
      dvt: r.dvt,
      tonSo: r.slHeThong,
      thucTe: r.slThucTe,
      chenhLech: r.chenhLech,
      trangThai: r.trangThai,
      nguoiKiem: uniqueJoin(agg?.users || []),
      viTriKiem: uniqueJoin(agg?.locations || []),
      thoiGianKiem: thoiGian,
      soLanDem: r.soLanDem || agg?.soLan || 0,
      ghiChu: r.ghiChu || '',
      ngoaiDanhMuc: r.ngoaiDanhMuc,
    };
  });
}

/**
 * Biên bản kiểm kê theo chi nhánh (kho): chứng từ lưu trữ, chữ ký 2 bên.
 * Sheet: Bia, ChiTiet, ChiTietLuotDem, ChuKy.
 */
export function buildBienBanWorkbook(opts: {
  storeLabel: string;
  session: ExportSessionInfo | null;
  rows: ExportReportRow[];
  counts: ExportCountRow[];
  summary: ExportSummary;
}): { workbook: XLSX.WorkBook; fileName: string } {
  const { storeLabel, session, rows, counts, summary } = opts;
  const workbook = XLSX.utils.book_new();
  const lines = buildBienBanLines(rows, counts);
  const checkers = uniqueJoin(counts.map((c) => c.userName));
  const locations = uniqueJoin(counts.map((c) => c.location));
  const firstCount = counts[0]?.time || '—';
  const lastCount = counts.length ? counts[counts.length - 1].time : '—';

  const bia = XLSX.utils.aoa_to_sheet([
    ['BIÊN BẢN KIỂM KÊ'],
    [`Chi nhánh: ${storeLabel}`],
    [],
    ['Kho / chi nhánh', storeLabel],
    ['Đợt kiểm kê', session?.name || '—'],
    ['Trạng thái đợt', session?.status === 'closed' ? 'Đã chốt số' : 'Đang kiểm'],
    ['Tồn phần mềm lấy lúc', fmt(session?.stockTakenAt)],
    ['Mở đợt lúc', fmt(session?.openedAt)],
    ['Chốt đợt lúc', session?.status === 'closed' ? fmt(session?.closedAt) : '—'],
    ['Tồn lúc chốt', session?.closeStockTakenAt ? fmt(session.closeStockTakenAt) : 'Chưa nạp'],
    ['Thời gian kiểm (lượt đầu → cuối)', `${firstCount} → ${lastCount}`],
    ['Người kiểm (toàn đợt)', checkers || '—'],
    ['Vị trí đã kiểm', locations || '—'],
    [],
    ['Tóm tắt'],
    ['Tổng dòng báo cáo', summary.totalRows],
    ['Đã kiểm (trong DM)', summary.counted],
    ['Chưa kiểm (tồn > 0)', summary.uncounted],
    ['Khớp', summary.match],
    ['Dư hàng', summary.surplus],
    ['Thiếu hàng', summary.shortage],
    ['Ngoài danh mục', summary.outside],
    ['Tổng số dư', summary.totalSurplusQty],
    ['Tổng số thiếu', summary.totalShortageQty],
    [],
    ['Ghi chú'],
    ['Biên bản cả chi nhánh — có thể rất dài. Để ký A4 theo từng vị trí, dùng In biên bản A4 trên panel Khu / vị trí.'],
    ['Biên bản dùng để lưu trữ / chứng từ. Chữ ký xác nhận ở sheet ChuKy.'],
    ['Tồn phần mềm = tồn phần mềm tại thời điểm lấy tồn đợt. Thực tế = tổng số đã đếm (ĐVT cơ sở).'],
  ]);
  bia['!cols'] = [{ wch: 36 }, { wch: 55 }];
  XLSX.utils.book_append_sheet(workbook, bia, 'Bia');

  const chiTietData = lines.map((l) => ({
    STT: l.stt,
    'Mã hàng': l.maHang,
    'Tên hàng': l.tenHang,
    ĐVT: l.dvt,
    'Tồn phần mềm': l.tonSo,
    'Thực tế': l.thucTe ?? '',
    'Chênh lệch': l.chenhLech ?? '',
    'Trạng thái': l.trangThai,
    'Người kiểm': l.nguoiKiem,
    'Vị trí kiểm': l.viTriKiem,
    'Thời gian kiểm kê': l.thoiGianKiem,
    'Số lần đếm': l.soLanDem,
    'Ngoài DM': l.ngoaiDanhMuc ? 'Có' : '',
    'Ghi chú': l.ghiChu,
  }));
  const chiTiet = XLSX.utils.json_to_sheet(chiTietData.length ? chiTietData : [{ STT: '' }]);
  chiTiet['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 42 },
    { wch: 8 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 22 },
    { wch: 18 },
    { wch: 28 },
    { wch: 10 },
    { wch: 10 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(workbook, chiTiet, 'ChiTiet');

  const luotData = counts.map((c, i) => ({
    STT: i + 1,
    'Thời gian kiểm kê': c.time,
    'Vị trí kiểm': c.location || '(Không có vị trí)',
    'Mã hàng': c.maHang,
    'Tên hàng': c.tenHang,
    ĐVT: c.dvt,
    'Tồn phần mềm': c.slHeThong,
    'Thực tế': c.slThucTe,
    'Chênh lệch': Number(c.slThucTe) - Number(c.slHeThong),
    'Người kiểm': c.userName,
    'Mã vạch': c.maVach,
    'Ngoài DM': c.isOutside ? 'Có' : '',
    'Số nhập': c.enteredQty ?? '',
    'ĐVT nhập': c.enteredDvt || '',
    'Tỉ lệ': c.ratio ?? '',
  }));
  const luot = XLSX.utils.json_to_sheet(luotData.length ? luotData : [{ STT: '' }]);
  luot['!cols'] = [
    { wch: 5 },
    { wch: 20 },
    { wch: 16 },
    { wch: 14 },
    { wch: 40 },
    { wch: 8 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 16 },
    { wch: 14 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 8 },
  ];
  XLSX.utils.book_append_sheet(workbook, luot, 'ChiTietLuotDem');

  const chuKy = XLSX.utils.aoa_to_sheet([
    ['CHỮ KÝ XÁC NHẬN BIÊN BẢN KIỂM KÊ'],
    [],
    ['Chi nhánh', storeLabel],
    ['Đợt kiểm kê', session?.name || '—'],
    ['Ngày lập biên bản', new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })],
    [],
    ['Hai bên cùng ký xác nhận số liệu trên biên bản này là đúng với kết quả kiểm kê thực tế.'],
    [],
    ['BÊN ĐI KIỂM', '', 'BÊN CỬA HÀNG'],
    ['(Đoàn / người đi kiểm kê)', '', '(Đại diện cửa hàng / thủ kho)'],
    [],
    ['Họ tên: ........................', '', 'Họ tên: ........................'],
    [],
    [],
    ['Chữ ký:', '', 'Chữ ký:'],
    [],
    [],
    [],
    ['Ngày ...... / ...... / ..........', '', 'Ngày ...... / ...... / ..........'],
  ]);
  chuKy['!cols'] = [{ wch: 36 }, { wch: 8 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(workbook, chuKy, 'ChuKy');

  const fileName = `BienBanKiemKe_${slug(storeLabel)}${session?.name ? `_${slug(session.name)}` : ''}.xlsx`;
  return { workbook, fileName };
}

export type BienBanLocationInfo = {
  location: string;
  locationLabel: string;
  rowCount: number;
  itemCount: number;
  totalQty: number;
};

export type BienBanLocationMeta = {
  storeLabel: string;
  location: string;
  locationLabel: string;
  session: ExportSessionInfo | null;
  locked?: boolean;
  lockedAt?: string | null;
  lockedBy?: string | null;
  printedAt?: string;
};

const locationLabelOf = (location: string) => (location.trim() ? location : '(Không có vị trí)');

/** Danh sách vị trí có lượt đếm — dùng để chọn xuất biên bản từng khu. */
export function listBienBanLocations(counts: ExportCountRow[]): BienBanLocationInfo[] {
  const map = new Map<string, { rowCount: number; items: Set<string>; totalQty: number }>();
  for (const c of counts) {
    const loc = c.location || '';
    let agg = map.get(loc);
    if (!agg) {
      agg = { rowCount: 0, items: new Set(), totalQty: 0 };
      map.set(loc, agg);
    }
    agg.rowCount += 1;
    agg.items.add(`${c.isOutside ? '1' : '0'}|${c.maHang}`);
    agg.totalQty += Number(c.slThucTe) || 0;
  }
  return [...map.entries()]
    .map(([location, agg]) => ({
      location,
      locationLabel: locationLabelOf(location),
      rowCount: agg.rowCount,
      itemCount: agg.items.size,
      totalQty: agg.totalQty,
    }))
    .sort((a, b) => a.locationLabel.localeCompare(b.locationLabel, 'vi'));
}

export function filterCountsByLocation(counts: ExportCountRow[], location: string): ExportCountRow[] {
  const key = location || '';
  return counts.filter((c) => (c.location || '') === key);
}

/**
 * Gom dòng biên bản theo đúng một vị trí.
 * Tồn phần mềm = tồn phần mềm (sys) gắn trên dòng đếm; thực tế = tổng SL đếm tại vị trí;
 * chênh = thực tế tại vị trí − tồn phần mềm (tham chiếu — không thay biên bản / báo cáo toàn chi nhánh).
 */
export function buildBienBanLinesForLocation(countsAtLocation: ExportCountRow[]): BienBanLine[] {
  type Agg = {
    maHang: string;
    tenHang: string;
    dvt: string;
    tonSo: number;
    thucTe: number;
    users: string[];
    times: string[];
    soLan: number;
    ngoaiDanhMuc: boolean;
  };
  const byKey = new Map<string, Agg>();

  for (const c of countsAtLocation) {
    const key = `${c.isOutside ? '1' : '0'}|${c.maHang}`;
    let agg = byKey.get(key);
    if (!agg) {
      agg = {
        maHang: c.maHang,
        tenHang: c.tenHang,
        dvt: c.dvt,
        tonSo: Number(c.slHeThong) || 0,
        thucTe: 0,
        users: [],
        times: [],
        soLan: 0,
        ngoaiDanhMuc: Boolean(c.isOutside),
      };
      byKey.set(key, agg);
    }
    agg.thucTe += Number(c.slThucTe) || 0;
    agg.soLan += 1;
    if (c.userName) agg.users.push(c.userName);
    if (c.time) agg.times.push(c.time);
    if (c.tenHang) agg.tenHang = c.tenHang;
    if (c.dvt) agg.dvt = c.dvt;
    // giữ tồn phần mềm mới nhất nếu có
    if (c.slHeThong != null && !Number.isNaN(Number(c.slHeThong))) agg.tonSo = Number(c.slHeThong);
  }

  const lines = [...byKey.values()].sort((a, b) =>
    a.tenHang.localeCompare(b.tenHang, 'vi') || a.maHang.localeCompare(b.maHang, 'vi')
  );

  return lines.map((l, i) => {
    let thoiGian = '';
    if (l.times.length === 1) thoiGian = l.times[0];
    else if (l.times.length > 1) thoiGian = `${l.times[0]} → ${l.times[l.times.length - 1]}`;
    return {
      stt: i + 1,
      maHang: l.maHang,
      tenHang: l.tenHang,
      dvt: l.dvt,
      tonSo: l.tonSo,
      thucTe: l.thucTe,
      chenhLech: l.thucTe - l.tonSo,
      trangThai: l.thucTe === l.tonSo ? 'Khớp' : l.thucTe > l.tonSo ? 'Dư' : 'Thiếu',
      nguoiKiem: uniqueJoin(l.users),
      viTriKiem: '',
      thoiGianKiem: thoiGian,
      soLanDem: l.soLan,
      ghiChu: '',
      ngoaiDanhMuc: l.ngoaiDanhMuc,
    };
  });
}

function escapeHtml(s: unknown) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function locationMetaBits(meta: BienBanLocationMeta, lines: BienBanLine[], countsAtLocation: ExportCountRow[]) {
  const checkers = uniqueJoin(countsAtLocation.map((c) => c.userName).concat(lines.map((l) => l.nguoiKiem)));
  const first = countsAtLocation[0]?.time || lines[0]?.thoiGianKiem || '—';
  const last = countsAtLocation.length
    ? countsAtLocation[countsAtLocation.length - 1].time
    : lines[lines.length - 1]?.thoiGianKiem || '—';
  const printedAt =
    meta.printedAt ||
    new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
  return { checkers, first, last, printedAt };
}

/** Excel biên bản một vị trí — gọn để in A4 / ký. */
export function buildBienBanLocationWorkbook(opts: {
  meta: BienBanLocationMeta;
  lines: BienBanLine[];
  countsAtLocation?: ExportCountRow[];
}): { workbook: XLSX.WorkBook; fileName: string } {
  const { meta, lines } = opts;
  const countsAtLocation = opts.countsAtLocation || [];
  const { checkers, first, last, printedAt } = locationMetaBits(meta, lines, countsAtLocation);
  const workbook = XLSX.utils.book_new();

  const bia = XLSX.utils.aoa_to_sheet([
    ['BIÊN BẢN KIỂM KÊ'],
    [`Chi nhánh: ${meta.storeLabel}`],
    [`Vị trí: ${meta.locationLabel}`],
    [],
    ['Chi nhánh', meta.storeLabel],
    ['Vị trí / khu', meta.locationLabel],
    ['Đợt kiểm kê', meta.session?.name || '—'],
    ['Trạng thái đợt', meta.session?.status === 'closed' ? 'Đã chốt số' : 'Đang kiểm'],
    ['Tồn phần mềm lấy lúc', fmt(meta.session?.stockTakenAt)],
    [
      'Trạng thái khu',
      meta.locked
        ? `Đã khóa (${fmt(meta.lockedAt)}${meta.lockedBy ? ` · ${meta.lockedBy}` : ''})`
        : 'Chưa khóa',
    ],
    ['Thời gian kiểm tại vị trí', `${first} → ${last}`],
    ['Người kiểm tại vị trí', checkers || '—'],
    ['Ngày lập biên bản', printedAt],
    [],
    ['Tóm tắt vị trí'],
    ['Số mã', lines.length],
    ['Tổng thực tế tại vị trí', lines.reduce((s, l) => s + (Number(l.thucTe) || 0), 0)],
    [],
    ['Ghi chú'],
    ['Biên bản theo từng vị trí — in khổ A4 để hai bên cùng ký.'],
    ['Tồn phần mềm = tồn phần mềm toàn kho (tham chiếu). Thực tế = số đếm tại đúng vị trí này.'],
    ['Chênh lệch cột này = thực tế tại vị trí − tồn phần mềm; đối chiếu toàn chi nhánh dùng báo cáo / biên bản tổng.'],
  ]);
  bia['!cols'] = [{ wch: 34 }, { wch: 52 }];
  XLSX.utils.book_append_sheet(workbook, bia, 'Bia');

  const chiTietData = lines.map((l) => ({
    STT: l.stt,
    'Mã hàng': l.maHang,
    'Tên hàng': l.tenHang,
    ĐVT: l.dvt,
    'Tồn phần mềm': l.tonSo,
    'Thực tế (vị trí)': l.thucTe ?? '',
    Chênh: l.chenhLech ?? '',
    'Người kiểm': l.nguoiKiem,
    'Thời gian': l.thoiGianKiem,
    'Số lần': l.soLanDem,
    'Ngoài DM': l.ngoaiDanhMuc ? 'Có' : '',
  }));
  const chiTiet = XLSX.utils.json_to_sheet(chiTietData.length ? chiTietData : [{ STT: '' }]);
  chiTiet['!cols'] = [
    { wch: 5 },
    { wch: 14 },
    { wch: 40 },
    { wch: 8 },
    { wch: 10 },
    { wch: 14 },
    { wch: 10 },
    { wch: 18 },
    { wch: 26 },
    { wch: 8 },
    { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(workbook, chiTiet, 'ChiTiet');

  const chuKy = XLSX.utils.aoa_to_sheet([
    ['CHỮ KÝ XÁC NHẬN BIÊN BẢN KIỂM KÊ THEO VỊ TRÍ'],
    [],
    ['Chi nhánh', meta.storeLabel],
    ['Vị trí', meta.locationLabel],
    ['Đợt kiểm kê', meta.session?.name || '—'],
    ['Ngày lập', printedAt],
    [],
    ['Hai bên cùng ký xác nhận số liệu tại vị trí trên là đúng với kết quả kiểm kê thực tế.'],
    [],
    ['BÊN ĐI KIỂM', '', 'BÊN CỬA HÀNG'],
    ['(Người / đoàn đi kiểm)', '', '(Đại diện cửa hàng / thủ kho)'],
    [],
    ['Họ tên: ........................', '', 'Họ tên: ........................'],
    [],
    [],
    ['Chữ ký:', '', 'Chữ ký:'],
    [],
    [],
    [],
    ['Ngày ...... / ...... / ..........', '', 'Ngày ...... / ...... / ..........'],
  ]);
  chuKy['!cols'] = [{ wch: 36 }, { wch: 8 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(workbook, chuKy, 'ChuKy');

  const fileName = `BienBan_${slug(meta.storeLabel)}_${slug(meta.locationLabel)}${
    meta.session?.name ? `_${slug(meta.session.name)}` : ''
  }.xlsx`;
  return { workbook, fileName };
}

/** Một file Excel: mỗi vị trí một sheet ChiTiet (+ sheet Mục lục). */
export function buildBienBanAllLocationsWorkbook(opts: {
  storeLabel: string;
  session: ExportSessionInfo | null;
  counts: ExportCountRow[];
}): { workbook: XLSX.WorkBook; fileName: string } {
  const { storeLabel, session, counts } = opts;
  const workbook = XLSX.utils.book_new();
  const locations = listBienBanLocations(counts);
  const printedAt = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });

  const mucLuc = XLSX.utils.aoa_to_sheet([
    ['BIÊN BẢN KIỂM KÊ — THEO TỪNG VỊ TRÍ'],
    [`Chi nhánh: ${storeLabel}`],
    [`Đợt: ${session?.name || '—'}`],
    [`Lập lúc: ${printedAt}`],
    [],
    ['In từng sheet vị trí khổ A4 (hoặc dùng nút In biên bản trên panel khu). Không dùng biên bản cả chi nhánh nếu quá dài.'],
    [],
    ['STT', 'Vị trí', 'Số mã', 'Số dòng đếm', 'Tổng SL', 'Tên sheet'],
    ...locations.map((loc, i) => {
      const sheetName = excelSheetName(loc.locationLabel, i);
      return [i + 1, loc.locationLabel, loc.itemCount, loc.rowCount, loc.totalQty, sheetName];
    }),
  ]);
  mucLuc['!cols'] = [{ wch: 6 }, { wch: 28 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(workbook, mucLuc, 'MucLuc');

  locations.forEach((loc, i) => {
    const atLoc = filterCountsByLocation(counts, loc.location);
    const lines = buildBienBanLinesForLocation(atLoc);
    const { checkers, first, last } = locationMetaBits(
      {
        storeLabel,
        location: loc.location,
        locationLabel: loc.locationLabel,
        session,
      },
      lines,
      atLoc
    );
    const rows = [
      ['BIÊN BẢN KIỂM KÊ'],
      [`Chi nhánh: ${storeLabel}`],
      [`Vị trí: ${loc.locationLabel}`],
      [`Đợt: ${session?.name || '—'} · Người kiểm: ${checkers || '—'} · ${first} → ${last}`],
      [],
      ['STT', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Tồn phần mềm', 'Thực tế', 'Chênh', 'Người kiểm', 'Thời gian', 'Ngoài DM'],
      ...lines.map((l) => [
        l.stt,
        l.maHang,
        l.tenHang,
        l.dvt,
        l.tonSo,
        l.thucTe ?? '',
        l.chenhLech ?? '',
        l.nguoiKiem,
        l.thoiGianKiem,
        l.ngoaiDanhMuc ? 'Có' : '',
      ]),
      [],
      ['BÊN ĐI KIỂM — Họ tên / chữ ký', '', '', 'BÊN CỬA HÀNG — Họ tên / chữ ký'],
    ];
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = [
      { wch: 5 },
      { wch: 14 },
      { wch: 36 },
      { wch: 8 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 16 },
      { wch: 22 },
      { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(workbook, sheet, excelSheetName(loc.locationLabel, i));
  });

  const fileName = `BienBanTheoViTri_${slug(storeLabel)}${session?.name ? `_${slug(session.name)}` : ''}.xlsx`;
  return { workbook, fileName };
}

function excelSheetName(label: string, index: number) {
  const base = slug(label).slice(0, 22) || `ViTri_${index + 1}`;
  const name = `${index + 1}_${base}`;
  return name.slice(0, 31);
}

const BIEN_BAN_LOCATION_PRINT_CSS = `
  @page { size: A4; margin: 10mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: "Times New Roman", Times, serif; font-size: 11px; color: #111; margin: 0; }
  h1 { font-size: 16px; margin: 0 0 2px; text-align: center; text-transform: uppercase; letter-spacing: 0.02em; }
  .sub { text-align: center; font-size: 12px; font-weight: bold; margin-bottom: 8px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 16px; margin-bottom: 8px; line-height: 1.35; }
  .meta div b { display: inline-block; min-width: 118px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { border: 1px solid #222; padding: 2px 4px; vertical-align: top; word-wrap: break-word; }
  th { background: #f0f0f0; font-size: 10px; text-align: center; }
  td.c { text-align: center; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; }
  td.small { font-size: 9px; }
  col.c-stt { width: 4%; } col.c-ma { width: 11%; } col.c-ten { width: 28%; } col.c-dvt { width: 6%; }
  col.c-num { width: 8%; } col.c-ng { width: 14%; } col.c-tg { width: 13%; }
  .note { margin: 6px 0 0; font-size: 10px; color: #333; }
  .sign { display: flex; justify-content: space-between; margin-top: 22px; page-break-inside: avoid; }
  .sign div { width: 46%; text-align: center; font-size: 11px; line-height: 1.4; }
  .sign .role { font-weight: bold; text-transform: uppercase; }
  .sign .space { height: 48px; }
  .noprint { margin: 0 0 10px; }
  .zone-section { page-break-after: always; }
  .zone-section:last-child { page-break-after: auto; }
  @media print {
    .noprint { display: none !important; }
    body { font-size: 10.5px; }
    th, td { padding: 1px 3px; }
    .zone-section { page-break-after: always; }
    .zone-section:last-child { page-break-after: auto; }
  }
`;

export type BienBanLocationPrintPayload = {
  meta: BienBanLocationMeta;
  lines: BienBanLine[];
  countsAtLocation?: ExportCountRow[];
};

/** Nội dung một vị trí (không gồm thẻ html) — dùng ghép in nhiều khu 1 lần. */
export function buildBienBanLocationSectionHtml(opts: BienBanLocationPrintPayload): string {
  const { meta, lines } = opts;
  const countsAtLocation = opts.countsAtLocation || [];
  const { checkers, first, last, printedAt } = locationMetaBits(meta, lines, countsAtLocation);
  const totalThucTe = lines.reduce((s, l) => s + (Number(l.thucTe) || 0), 0);

  const trs = lines
    .map(
      (l) => `<tr>
      <td class="c">${l.stt}</td>
      <td>${escapeHtml(l.maHang)}</td>
      <td>${escapeHtml(l.tenHang)}${l.ngoaiDanhMuc ? ' <em>(ngoài DM)</em>' : ''}</td>
      <td class="c">${escapeHtml(l.dvt)}</td>
      <td class="n">${escapeHtml(l.tonSo)}</td>
      <td class="n">${escapeHtml(l.thucTe ?? '')}</td>
      <td class="n">${escapeHtml(l.chenhLech ?? '')}</td>
      <td>${escapeHtml(l.nguoiKiem)}</td>
      <td class="small">${escapeHtml(l.thoiGianKiem)}</td>
    </tr>`
    )
    .join('');

  return `<section class="zone-section">
<h1>Biên bản kiểm kê</h1>
<div class="sub">${escapeHtml(meta.storeLabel)} — Vị trí: ${escapeHtml(meta.locationLabel)}</div>
<div class="meta">
  <div><b>Chi nhánh:</b> ${escapeHtml(meta.storeLabel)}</div>
  <div><b>Vị trí:</b> ${escapeHtml(meta.locationLabel)}${meta.locked ? ' (đã khóa)' : ''}</div>
  <div><b>Đợt kiểm kê:</b> ${escapeHtml(meta.session?.name || '—')}</div>
  <div><b>Người kiểm:</b> ${escapeHtml(checkers || '—')}</div>
  <div><b>Thời gian kiểm:</b> ${escapeHtml(first)} → ${escapeHtml(last)}</div>
  <div><b>Ngày lập:</b> ${escapeHtml(printedAt)}</div>
  <div><b>Số mã / tổng SL:</b> ${lines.length} mã · ${escapeHtml(totalThucTe)}</div>
  <div><b>Tồn phần mềm lấy lúc:</b> ${escapeHtml(fmt(meta.session?.stockTakenAt))}</div>
</div>
<table>
  <colgroup>
    <col class="c-stt"/><col class="c-ma"/><col class="c-ten"/><col class="c-dvt"/>
    <col class="c-num"/><col class="c-num"/><col class="c-num"/><col class="c-ng"/><col class="c-tg"/>
  </colgroup>
  <thead>
    <tr>
      <th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th>
      <th>Tồn phần mềm</th><th>Thực tế</th><th>Chênh</th>
      <th>Người kiểm</th><th>Thời gian</th>
    </tr>
  </thead>
  <tbody>${trs || '<tr><td colspan="9" class="c">Chưa có dòng đếm tại vị trí này</td></tr>'}</tbody>
</table>
<p class="note">Tồn phần mềm = tồn phần mềm toàn kho (tham chiếu). Thực tế = số đếm tại vị trí này. Hai bên ký xác nhận kết quả kiểm tại vị trí.</p>
<div class="sign">
  <div>
    <div class="role">Bên đi kiểm</div>
    <div>(Người / đoàn đi kiểm kê)</div>
    <div class="space"></div>
    <div>Họ tên: ........................</div>
    <div>Chữ ký</div>
    <div>Ngày ...... / ...... / ..........</div>
  </div>
  <div>
    <div class="role">Bên cửa hàng</div>
    <div>(Đại diện cửa hàng / thủ kho)</div>
    <div class="space"></div>
    <div>Họ tên: ........................</div>
    <div>Chữ ký</div>
    <div>Ngày ...... / ...... / ..........</div>
  </div>
</div>
</section>`;
}

function openBienBanLocationPrintDocument(opts: {
  title: string;
  buttonLabel: string;
  hint: string;
  bodyHtml: string;
}) {
  const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"/>
<title>${escapeHtml(opts.title)}</title>
<style>${BIEN_BAN_LOCATION_PRINT_CSS}</style></head><body>
<div class="noprint">
  <button type="button" onclick="window.print()" style="padding:8px 14px;font-weight:bold;">${escapeHtml(opts.buttonLabel)}</button>
  <span style="margin-left:8px;color:#444;">${escapeHtml(opts.hint)}</span>
</div>
${opts.bodyHtml}
<script>window.onload=function(){setTimeout(function(){window.print()},280)}</script>
</body></html>`;

  openHtmlPrintWindow(html, { width: 900, height: 700, title: opts.title });
}

/** In HTML khổ A4 — ưu tiên ký tay 2 bên. */
export function printBienBanLocation(opts: BienBanLocationPrintPayload) {
  openBienBanLocationPrintDocument({
    title: `Biên bản kiểm kê — ${opts.meta.locationLabel}`,
    buttonLabel: 'In biên bản A4',
    hint: 'Chọn khổ A4 · căn lề tối thiểu · tắt Headers/Footers nếu trình duyệt thêm URL.',
    bodyHtml: buildBienBanLocationSectionHtml(opts),
  });
}

/**
 * In lại tất cả các khu / vị trí trong 1 lệnh in (mỗi vị trí sang trang A4 mới).
 * Cùng layout với «In biên bản A4» từng khu.
 */
export function printBienBanAllLocations(opts: {
  locations: BienBanLocationPrintPayload[];
  storeLabel?: string;
}) {
  const locations = opts.locations.filter((loc) => loc.lines.length > 0 || (loc.countsAtLocation?.length ?? 0) > 0);
  if (!locations.length) {
    if (typeof window !== 'undefined') {
      alert('Chưa có khu nào có dữ liệu đếm để in biên bản.');
    }
    return;
  }

  const storeLabel = opts.storeLabel || locations[0]?.meta.storeLabel || '';
  const bodyHtml = locations.map((loc) => buildBienBanLocationSectionHtml(loc)).join('\n');
  openBienBanLocationPrintDocument({
    title: storeLabel
      ? `Biên bản kiểm kê — tất cả khu (${storeLabel})`
      : 'Biên bản kiểm kê — tất cả khu',
    buttonLabel: 'In lại tất cả các khu',
    hint: `In ${locations.length} khu · khổ A4 · mỗi vị trí một trang mới · tắt Headers/Footers nếu trình duyệt thêm URL.`,
    bodyHtml,
  });
}
