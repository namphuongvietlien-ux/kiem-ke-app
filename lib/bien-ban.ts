import * as XLSX from 'xlsx';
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
    ['Tồn kho (sổ) lấy lúc', fmt(session?.stockTakenAt)],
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
    ['Biên bản dùng để lưu trữ / chứng từ. Chữ ký xác nhận ở sheet ChuKy.'],
    ['Tồn kho (sổ) = tồn phần mềm tại thời điểm lấy tồn đợt. Thực tế = tổng số đã đếm (ĐVT cơ sở).'],
  ]);
  bia['!cols'] = [{ wch: 36 }, { wch: 55 }];
  XLSX.utils.book_append_sheet(workbook, bia, 'Bia');

  const chiTietData = lines.map((l) => ({
    STT: l.stt,
    'Mã hàng': l.maHang,
    'Tên hàng': l.tenHang,
    ĐVT: l.dvt,
    'Tồn kho (sổ)': l.tonSo,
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
    'Tồn kho (sổ)': c.slHeThong,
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
