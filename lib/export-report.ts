import * as XLSX from 'xlsx';

export type ExportReportRow = {
  maHang: string;
  tenHang: string;
  dvt: string;
  slHeThong: number;
  slThucTe: number | null;
  chenhLech: number | null;
  trangThai: string;
  daKiem: boolean;
  ngoaiDanhMuc: boolean;
  soLanDem: number;
  soNguoiDem: number;
  ghiChu: string;
  tonLucChot: number | null;
  chenhLechSoVoiChot: number | null;
  canDemLai: boolean;
  /** Cột nghi vấn từ NXTK (không dùng cho biên bản mẫu K9). */
  nghiVan?: string;
};

export type ExportCountRow = {
  time: string;
  location: string;
  maHang: string;
  tenHang: string;
  slHeThong: number;
  slThucTe: number;
  dvt: string;
  maVach: string;
  userName: string;
  isOutside: boolean;
  enteredQty: number | null;
  enteredDvt: string;
  ratio: number | null;
};

export type ExportSessionInfo = {
  id?: number;
  name: string;
  status: string;
  stockTakenAt: string | null;
  openedAt: string | null;
  closedAt: string | null;
  closeStockTakenAt?: string | null;
};

export type ExportSummary = {
  totalRows: number;
  counted: number;
  uncounted: number;
  match: number;
  surplus: number;
  shortage: number;
  outside: number;
  recount: number;
  multiCount: number;
  totalSurplusQty: number;
  totalShortageQty: number;
  hasCloseStock: boolean;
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

function sheetFromObjects(rows: Record<string, unknown>[], cols: { key: string; header: string; width: number }[]) {
  const data = rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const c of cols) o[c.header] = r[c.key];
    return o;
  });
  const ws = XLSX.utils.json_to_sheet(data.length ? data : [{}]);
  ws['!cols'] = cols.map((c) => ({ wch: c.width }));
  return ws;
}

const REPORT_COLS = [
  { key: 'maHang', header: 'Mã hàng', width: 15 },
  { key: 'tenHang', header: 'Tên hàng', width: 45 },
  { key: 'dvt', header: 'ĐVT', width: 8 },
  { key: 'slHeThong', header: 'Hệ thống', width: 12 },
  { key: 'slThucTe', header: 'Thực tế', width: 12 },
  { key: 'chenhLech', header: 'Chênh lệch', width: 12 },
  { key: 'trangThai', header: 'Trạng thái', width: 16 },
  { key: 'soLanDem', header: 'Số lần đếm', width: 12 },
  { key: 'soNguoiDem', header: 'Số người đếm', width: 12 },
  { key: 'ghiChu', header: 'Ghi chú', width: 35 },
  { key: 'nghiVan', header: 'Nghi vấn', width: 42 },
  { key: 'tonLucChot', header: 'Tồn lúc chốt', width: 12 },
  { key: 'chenhLechSoVoiChot', header: 'Chênh vs lúc chốt', width: 16 },
];

/** Tạo file Excel nhiều sheet theo docs/CORE_LOGIC.md mục 8.2 */
export function buildReportWorkbook(opts: {
  storeLabel: string;
  session: ExportSessionInfo | null;
  rows: ExportReportRow[];
  counts: ExportCountRow[];
  summary: ExportSummary;
  /** Map mã → nghi vấn (từ import NXTK). Gắn vào cột «Nghi vấn». */
  nghiVanByMa?: Record<string, string>;
}): { workbook: XLSX.WorkBook; fileName: string } {
  const { storeLabel, session, counts, summary } = opts;
  const nghi = opts.nghiVanByMa || {};
  const rows = opts.rows.map((r) => ({
    ...r,
    nghiVan: r.nghiVan || nghi[r.maHang] || '',
  }));
  const workbook = XLSX.utils.book_new();

  const pct =
    summary.counted + summary.uncounted > 0
      ? Math.round((summary.counted / (summary.counted + summary.uncounted)) * 1000) / 10
      : 0;

  const tongHop = XLSX.utils.aoa_to_sheet([
    ['Kho', storeLabel],
    ['Đợt kiểm kê', session?.name || '—'],
    ['Trạng thái đợt', session?.status === 'closed' ? 'Đã chốt số' : 'Đang kiểm'],
    ['Tồn kho lấy lúc', fmt(session?.stockTakenAt)],
    ['Tồn lúc chốt', session?.closeStockTakenAt ? fmt(session.closeStockTakenAt) : 'Chưa nạp'],
    [],
    ['Chỉ số', 'Giá trị'],
    ['Tổng dòng báo cáo', summary.totalRows],
    ['Đã kiểm (trong danh mục)', summary.counted],
    ['Chưa kiểm (tồn > 0)', summary.uncounted],
    ['% đã kiểm / (đã + chưa)', `${pct}%`],
    ['Khớp', summary.match],
    ['Dư hàng', summary.surplus],
    ['Thiếu hàng', summary.shortage],
    ['Ngoài danh mục', summary.outside],
    ['Cần đếm lại', summary.recount],
    ['Mã đếm nhiều lần', summary.multiCount],
    ['Tổng số dư', summary.totalSurplusQty],
    ['Tổng số thiếu', summary.totalShortageQty],
  ]);
  tongHop['!cols'] = [{ wch: 28 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(workbook, tongHop, 'TongHop');

  const mapRow = (r: ExportReportRow) => ({ ...r });

  // Tất cả mã đã kiểm trong danh mục (gồm Khớp / Dư / Thiếu) — kết quả kiểm kê đầy đủ.
  XLSX.utils.book_append_sheet(
    workbook,
    sheetFromObjects(rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc).map(mapRow), REPORT_COLS),
    'DaKiem'
  );
  // Chỉ mã lệch (không gồm Khớp) — giữ cho xử lý lệch / MISA / cấn trừ.
  XLSX.utils.book_append_sheet(
    workbook,
    sheetFromObjects(rows.filter((r) => r.daKiem && !r.ngoaiDanhMuc && r.trangThai !== 'Khớp').map(mapRow), REPORT_COLS),
    'ChenhLech'
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheetFromObjects(rows.filter((r) => r.trangThai === 'Chưa kiểm').map(mapRow), REPORT_COLS),
    'ChuaKiem'
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheetFromObjects(rows.filter((r) => r.ngoaiDanhMuc).map(mapRow), REPORT_COLS),
    'NgoaiDanhMuc'
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheetFromObjects(rows.filter((r) => r.canDemLai).map(mapRow), REPORT_COLS),
    'CanDemLai'
  );

  const countCols = [
    { key: 'time', header: 'Thời gian', width: 20 },
    { key: 'location', header: 'Vị trí', width: 16 },
    { key: 'maHang', header: 'Mã hàng', width: 15 },
    { key: 'tenHang', header: 'Tên hàng', width: 40 },
    { key: 'slHeThong', header: 'Hệ thống', width: 10 },
    { key: 'slThucTe', header: 'Thực tế (ĐVT cơ sở)', width: 16 },
    { key: 'dvt', header: 'ĐVT', width: 8 },
    { key: 'enteredQty', header: 'Số nhập', width: 10 },
    { key: 'enteredDvt', header: 'ĐVT nhập', width: 10 },
    { key: 'ratio', header: 'Tỉ lệ', width: 8 },
    { key: 'maVach', header: 'Mã vạch', width: 16 },
    { key: 'userName', header: 'Người đếm', width: 16 },
    { key: 'isOutside', header: 'Ngoài DM', width: 10 },
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    sheetFromObjects(
      counts.map((c) => ({ ...c, isOutside: c.isOutside ? 'Có' : '' })),
      countCols
    ),
    'ChiTietLuotDem'
  );

  if (session) {
    const info = XLSX.utils.aoa_to_sheet([
      ['Kho', storeLabel],
      ['Đợt kiểm kê', session.name],
      ['Trạng thái', session.status === 'closed' ? 'Đã chốt số' : 'Đang kiểm'],
      ['Tồn kho lấy lúc', fmt(session.stockTakenAt)],
      ['Mở đợt lúc', fmt(session.openedAt)],
      ['Chốt lúc', session.status === 'closed' ? fmt(session.closedAt) : '—'],
      ['Tồn lúc chốt lấy lúc', session.closeStockTakenAt ? fmt(session.closeStockTakenAt) : 'Chưa nạp'],
    ]);
    info['!cols'] = [{ wch: 22 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(workbook, info, 'ThongTinDot');
  }

  const fileName = `${slug(storeLabel)}${session?.name ? `_${slug(session.name)}` : ''}_BaoCao.xlsx`;
  return { workbook, fileName };
}

export function summarizeRows(rows: ExportReportRow[]): ExportSummary {
  let counted = 0,
    uncounted = 0,
    match = 0,
    surplus = 0,
    shortage = 0,
    outside = 0,
    recount = 0,
    multiCount = 0,
    totalSurplusQty = 0,
    totalShortageQty = 0;
  for (const r of rows) {
    if (r.ngoaiDanhMuc) outside++;
    else if (!r.daKiem) {
      if (r.slHeThong > 0.001) uncounted++;
    } else {
      counted++;
      if (r.trangThai === 'Khớp') match++;
      else if (r.trangThai === 'Dư hàng') {
        surplus++;
        totalSurplusQty += r.chenhLech || 0;
      } else if (r.trangThai === 'Thiếu hàng') {
        shortage++;
        totalShortageQty += r.chenhLech || 0;
      }
    }
    if (r.canDemLai) recount++;
    if (r.soLanDem > 1) multiCount++;
  }
  return {
    totalRows: rows.length,
    counted,
    uncounted,
    match,
    surplus,
    shortage,
    outside,
    recount,
    multiCount,
    totalSurplusQty,
    totalShortageQty,
    hasCloseStock: rows.some((r) => r.tonLucChot !== null),
  };
}
