import * as XLSX from 'xlsx';
import type { ExportCountRow, ExportReportRow } from '@/lib/export-report';

/** MISA: tối đa 200 SKU / file nhập khẩu kiểm kê 1 phần */
export const MISA_MAX_SKU_PER_FILE = 200;

export type AdjustRow = {
  id: string;
  /** Mã lúc import (giữ để đối chiếu) */
  originalMaHang: string;
  maHang: string;
  maVach: string;
  tenHang: string;
  dvt: string;
  /** Tồn phần mềm lúc mở đợt / nguồn nạp (trước khi gắn tồn hiện tại) */
  slHeThong: number;
  /** Số lượng tồn thực tế dùng xuất MISA */
  slThucTe: number;
  /** Chênh lệch kiểm kê gốc = thực tế đếm − tồn đợt (khóa lúc nạp) */
  chenhLechKiemKe?: number;
  /** Tồn phần mềm hiện tại (file vừa upload), null = chưa gắn */
  tonHienTai?: number | null;
  soLo: string;
  hanSuDung: string;
  userName: string;
  location: string;
  nguon: string;
  excluded: boolean;
};

/** Map mã hàng → tồn hiện tại (file TỔNG HỢP TỒN KHO của đúng kho). */
export type CurrentStockMap = Map<string, number>;

/**
 * Gắn tồn hiện tại vào dòng lệch kiểm kê trước khi xuất MISA.
 * SL xuất = tồn hiện tại + chênh lệch kiểm kê (không dùng tồn lúc mở đợt làm mốc MISA).
 */
export function applyCurrentStockToRows(
  rows: AdjustRow[],
  currentStock: CurrentStockMap
): { rows: AdjustRow[]; matched: number; missing: number } {
  let matched = 0;
  let missing = 0;
  const next = rows.map((r) => {
    const ma = r.maHang.trim();
    const chenh =
      r.chenhLechKiemKe != null && Number.isFinite(r.chenhLechKiemKe)
        ? Number(r.chenhLechKiemKe)
        : (Number(r.slThucTe) || 0) - (Number(r.slHeThong) || 0);
    const has = ma !== '' && currentStock.has(ma);
    const tonNow = has ? Number(currentStock.get(ma)) || 0 : 0;
    if (has) matched++;
    else missing++;
    return {
      ...r,
      chenhLechKiemKe: chenh,
      tonHienTai: tonNow,
      slHeThong: tonNow,
      slThucTe: tonNow + chenh,
    };
  });
  return { rows: next, matched, missing };
}

/** Khóa chênh lệch kiểm kê ngay khi nạp nguồn (DB / KT / Excel lệch). */
export function lockInventoryVariance(rows: AdjustRow[]): AdjustRow[] {
  return rows.map((r) => ({
    ...r,
    chenhLechKiemKe:
      r.chenhLechKiemKe != null && Number.isFinite(r.chenhLechKiemKe)
        ? Number(r.chenhLechKiemKe)
        : (Number(r.slThucTe) || 0) - (Number(r.slHeThong) || 0),
    tonHienTai: null,
  }));
}

export function buildCurrentStockMap(
  stockRows: { ma_hang: string; qty: number }[]
): CurrentStockMap {
  const map: CurrentStockMap = new Map();
  for (const r of stockRows) {
    const ma = String(r.ma_hang || '').trim();
    if (!ma) continue;
    const qty = Number(r.qty);
    if (!Number.isFinite(qty)) continue;
    map.set(ma, (map.get(ma) || 0) + qty);
  }
  return map;
}

const foldHeader = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '');

function colIndex(headers: string[], candidates: string[]): number {
  const folded = headers.map(foldHeader);
  for (const c of candidates) {
    const f = foldHeader(c);
    const i = folded.findIndex((h) => h === f || h.includes(f));
    if (i >= 0) return i;
  }
  return -1;
}

function num(v: unknown): number {
  if (v === null || v === undefined || v === '') return NaN;
  if (typeof v === 'number') return v;
  const n = Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : NaN;
}

function text(v: unknown): string {
  return String(v ?? '').trim();
}

function newId(): string {
  return `r_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

type Agg = {
  maHang: string;
  maVach: string;
  tenHang: string;
  dvt: string;
  slHeThong: number;
  slThucTe: number;
  users: Set<string>;
  locations: Set<string>;
  nguon: string;
};

/** Đọc file báo cáo kiểm kê (hoặc sheet lệch) → danh sách dòng chỉnh sửa */
export function parseDiffWorkbook(buf: ArrayBuffer): { rows: AdjustRow[]; warnings: string[] } {
  const wb = XLSX.read(buf, { type: 'array' });
  const warnings: string[] = [];
  const byMa = new Map<string, Agg>();

  const upsert = ( partial: Partial<Agg> & { maHang: string } ) => {
    const key = partial.maHang.trim();
    if (!key) return;
    const prev = byMa.get(key) || {
      maHang: key,
      maVach: '',
      tenHang: '',
      dvt: '-',
      slHeThong: 0,
      slThucTe: 0,
      users: new Set<string>(),
      locations: new Set<string>(),
      nguon: '',
    };
    if (partial.maVach) prev.maVach = partial.maVach;
    if (partial.tenHang) prev.tenHang = partial.tenHang;
    if (partial.dvt) prev.dvt = partial.dvt;
    if (Number.isFinite(partial.slHeThong as number)) prev.slHeThong = partial.slHeThong as number;
    if (Number.isFinite(partial.slThucTe as number)) {
      // ChiTietLuotDem: cộng dồn; sheet tổng hợp: ghi đè
      if (partial.nguon === 'ChiTietLuotDem') prev.slThucTe += partial.slThucTe as number;
      else prev.slThucTe = partial.slThucTe as number;
    }
    if (partial.nguon) prev.nguon = prev.nguon ? `${prev.nguon}+${partial.nguon}` : partial.nguon;
    byMa.set(key, prev);
  };

  const readSheetObjects = (name: string) => {
    const sheet = wb.Sheets[name];
    if (!sheet) return [] as Record<string, unknown>[];
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  };

  // 1) Ưu tiên ChiTietLuotDem (cộng SL theo mã + giữ người/vị trí)
  if (wb.SheetNames.includes('ChiTietLuotDem')) {
    const rows = readSheetObjects('ChiTietLuotDem');
    let n = 0;
    for (const r of rows) {
      const keys = Object.keys(r);
      const headers = keys;
      // sheetFromObjects dùng header tiếng Việt làm key
      const ma = text(r['Mã hàng'] ?? r['maHang'] ?? r['Ma hang']);
      if (!ma) continue;
      const qty = num(r['Thực tế (ĐVT cơ sở)'] ?? r['Thực tế'] ?? r['slThucTe']);
      if (!Number.isFinite(qty)) continue;
      const user = text(r['Người đếm'] ?? r['userName']);
      const loc = text(r['Vị trí'] ?? r['location']);
      const aggKey = ma;
      upsert({
        maHang: aggKey,
        maVach: text(r['Mã vạch'] ?? r['maVach']),
        tenHang: text(r['Tên hàng'] ?? r['tenHang']),
        dvt: text(r['ĐVT'] ?? r['dvt']) || '-',
        slHeThong: num(r['Hệ thống'] ?? r['slHeThong']) || 0,
        slThucTe: qty,
        nguon: 'ChiTietLuotDem',
      });
      const a = byMa.get(aggKey)!;
      if (user) a.users.add(user);
      if (loc) a.locations.add(loc);
      n++;
    }
    if (n) warnings.push(`Đã gom ${n} lượt đếm từ sheet ChiTietLuotDem.`);
  }

  // 2) Sheet tổng hợp lệch / ngoài DM / toàn bộ
  const summarySheets = ['ChenhLech', 'NgoaiDanhMuc', 'CanDemLai', 'TongHopChiTiet'];
  for (const sn of wb.SheetNames) {
    if (!summarySheets.includes(sn) && !/chenh|leech|ngoai|lech/i.test(sn)) continue;
    if (sn === 'ChiTietLuotDem') continue;
    const rows = readSheetObjects(sn);
    let n = 0;
    for (const r of rows) {
      const ma = text(r['Mã hàng'] ?? r['maHang'] ?? r['Mã hàng hóa'] ?? r['Ma hang']);
      if (!ma) continue;
      // Nếu đã có từ ChiTietLuotDem thì chỉ bổ sung tên/ĐVT/hệ thống, không ghi đè SL
      const hasDetail = byMa.has(ma) && (byMa.get(ma)!.nguon || '').includes('ChiTietLuotDem');
      const thucTe = num(r['Thực tế'] ?? r['slThucTe'] ?? r['Số lượng tồn thực tế']);
      const heThong = num(r['Hệ thống'] ?? r['slHeThong']);
      if (hasDetail) {
        const a = byMa.get(ma)!;
        if (!a.tenHang) a.tenHang = text(r['Tên hàng'] ?? r['tenHang']);
        if ((!a.dvt || a.dvt === '-') && text(r['ĐVT'] ?? r['dvt'])) a.dvt = text(r['ĐVT'] ?? r['dvt']);
        if (Number.isFinite(heThong)) a.slHeThong = heThong;
        continue;
      }
      if (!Number.isFinite(thucTe) && !Number.isFinite(heThong)) continue;
      upsert({
        maHang: ma,
        maVach: text(r['Mã vạch'] ?? r['maVach']),
        tenHang: text(r['Tên hàng'] ?? r['tenHang'] ?? r['Tên hàng hóa']),
        dvt: text(r['ĐVT'] ?? r['dvt'] ?? r['Đơn vị tính']) || '-',
        slHeThong: Number.isFinite(heThong) ? heThong : 0,
        slThucTe: Number.isFinite(thucTe) ? thucTe : 0,
        nguon: sn,
      });
      n++;
    }
    if (n) warnings.push(`Đã đọc ${n} dòng từ sheet ${sn}.`);
  }

  // 3) Fallback: sheet đầu tiên nếu chưa có gì
  if (byMa.size === 0) {
    const sn = wb.SheetNames[0];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], { header: 1, defval: '' }) as unknown[][];
    let headerRow = -1;
    for (let i = 0; i < Math.min(aoa.length, 15); i++) {
      const row = (aoa[i] || []).map((x) => foldHeader(String(x)));
      if (row.some((h) => h.includes('mahang') || h.includes('tenhang') || h.includes('thucte'))) {
        headerRow = i;
        break;
      }
    }
    if (headerRow >= 0) {
      const headers = (aoa[headerRow] || []).map((x) => String(x));
      const iMa = colIndex(headers, ['Mã hàng', 'Mã hàng hóa', 'maHang']);
      const iTen = colIndex(headers, ['Tên hàng', 'Tên hàng hóa', 'tenHang']);
      const iDvt = colIndex(headers, ['ĐVT', 'Đơn vị tính', 'dvt']);
      const iMv = colIndex(headers, ['Mã vạch', 'maVach']);
      const iHt = colIndex(headers, ['Hệ thống', 'slHeThong']);
      const iTt = colIndex(headers, ['Thực tế', 'Số lượng tồn thực tế', 'slThucTe', 'Số lượng']);
      for (let r = headerRow + 1; r < aoa.length; r++) {
        const row = aoa[r] || [];
        const ma = text(iMa >= 0 ? row[iMa] : '');
        if (!ma) continue;
        upsert({
          maHang: ma,
          maVach: text(iMv >= 0 ? row[iMv] : ''),
          tenHang: text(iTen >= 0 ? row[iTen] : ''),
          dvt: text(iDvt >= 0 ? row[iDvt] : '') || '-',
          slHeThong: num(iHt >= 0 ? row[iHt] : 0) || 0,
          slThucTe: num(iTt >= 0 ? row[iTt] : 0) || 0,
          nguon: sn,
        });
      }
      warnings.push(`Đã đọc sheet "${sn}" (định dạng tự nhận).`);
    }
  }

  if (byMa.size === 0) {
    warnings.push('Không tìm thấy dòng dữ liệu hợp lệ trong file.');
  }

  const rows: AdjustRow[] = [...byMa.values()]
    .map((a) => ({
      id: newId(),
      originalMaHang: a.maHang,
      maHang: a.maHang,
      maVach: a.maVach,
      tenHang: a.tenHang,
      dvt: a.dvt || '-',
      slHeThong: a.slHeThong,
      slThucTe: a.slThucTe,
      soLo: '',
      hanSuDung: '',
      userName: [...a.users].join(', '),
      location: [...a.locations].join(', '),
      nguon: a.nguon,
      excluded: false,
    }))
    .sort((x, y) => x.maHang.localeCompare(y.maHang, 'vi'));

  return { rows, warnings };
}

function aggToAdjustRows(byMa: Map<string, Agg>): AdjustRow[] {
  return [...byMa.values()]
    .map((a) => ({
      id: newId(),
      originalMaHang: a.maHang,
      maHang: a.maHang,
      maVach: a.maVach,
      tenHang: a.tenHang,
      dvt: a.dvt || '-',
      slHeThong: a.slHeThong,
      slThucTe: a.slThucTe,
      soLo: '',
      hanSuDung: '',
      userName: [...a.users].join(', '),
      location: [...a.locations].join(', '),
      nguon: a.nguon,
      excluded: false,
    }))
    .sort((x, y) => x.maHang.localeCompare(y.maHang, 'vi'));
}

/**
 * Nạp từ báo cáo đợt trên DB (`/api/export`): ưu tiên cộng ChiTietLuotDem (counts),
 * fallback sheet tổng hợp (report đã kiểm). `onlyDiff` = chỉ mã lệch.
 */
export function rowsFromExportData(
  report: ExportReportRow[],
  counts: ExportCountRow[],
  opts?: { onlyDiff?: boolean; catalogScope?: 'all' | 'in' | 'out' }
): { rows: AdjustRow[]; warnings: string[] } {
  const warnings: string[] = [];
  const onlyDiff = opts?.onlyDiff !== false;
  const catalogScope = opts?.catalogScope || 'all';
  const byMa = new Map<string, Agg>();

  const scopedReport =
    catalogScope === 'in'
      ? report.filter((r) => !r.ngoaiDanhMuc)
      : catalogScope === 'out'
        ? report.filter((r) => r.ngoaiDanhMuc)
        : report;
  const allowedMa = new Set(scopedReport.map((r) => r.maHang));
  const reportByMa = new Map(scopedReport.map((r) => [r.maHang, r]));

  if (counts.length > 0) {
    for (const c of counts) {
      const ma = (c.maHang || '').trim();
      if (!ma) continue;
      if (catalogScope !== 'all' && !allowedMa.has(ma)) continue;
      const prev = byMa.get(ma) || {
        maHang: ma,
        maVach: '',
        tenHang: '',
        dvt: '-',
        slHeThong: 0,
        slThucTe: 0,
        users: new Set<string>(),
        locations: new Set<string>(),
        nguon: 'DB:counts',
      };
      prev.slThucTe += Number(c.slThucTe) || 0;
      if (c.maVach) prev.maVach = c.maVach;
      if (c.tenHang) prev.tenHang = c.tenHang;
      if (c.dvt) prev.dvt = c.dvt;
      if (c.userName) prev.users.add(c.userName);
      if (c.location) prev.locations.add(c.location);
      const rep = reportByMa.get(ma);
      if (rep) {
        prev.slHeThong = Number(rep.slHeThong) || 0;
        if (!prev.tenHang && rep.tenHang) prev.tenHang = rep.tenHang;
        if ((!prev.dvt || prev.dvt === '-') && rep.dvt) prev.dvt = rep.dvt;
      } else {
        prev.slHeThong = Number(c.slHeThong) || prev.slHeThong;
      }
      byMa.set(ma, prev);
    }
    warnings.push(`Đã nạp từ DB: ${counts.length} lượt đếm → ${byMa.size} mã.`);
  } else {
    for (const r of scopedReport) {
      if (!r.daKiem || r.slThucTe == null) continue;
      if (onlyDiff && r.trangThai === 'Khớp') continue;
      byMa.set(r.maHang, {
        maHang: r.maHang,
        maVach: '',
        tenHang: r.tenHang,
        dvt: r.dvt || '-',
        slHeThong: Number(r.slHeThong) || 0,
        slThucTe: Number(r.slThucTe) || 0,
        users: new Set(),
        locations: new Set(),
        nguon: 'DB:report',
      });
    }
    warnings.push(`Đã nạp từ DB báo cáo: ${byMa.size} mã (không có chi tiết lượt đếm).`);
  }

  if (onlyDiff && counts.length > 0) {
    for (const [ma, agg] of [...byMa.entries()]) {
      const rep = reportByMa.get(ma);
      if (rep?.trangThai === 'Khớp') byMa.delete(ma);
      else if (!rep && Math.abs(agg.slThucTe - agg.slHeThong) < 0.001) byMa.delete(ma);
    }
    warnings.push('Đã lọc chỉ mã lệch (bỏ khớp).');
  }

  if (byMa.size === 0) warnings.push('Không có mã nào để xuất — kiểm tra đợt / bộ lọc lệch.');
  return { rows: aggToAdjustRows(byMa), warnings };
}

/** Nạp từ dòng kế toán đã xác nhận (`adjust_lines`). */
export function rowsFromAdjustLines(
  lines: {
    id: number;
    maHang: string;
    ten: string;
    dvt: string;
    maVach: string;
    qtyDeXuat: number;
    qtyHeThong: number;
    status: string;
    note?: string;
    createdBy?: string;
  }[]
): { rows: AdjustRow[]; warnings: string[] } {
  const warnings: string[] = [];
  const ok = lines.filter((l) => l.status === 'da_xac_nhan' || l.status === 'da_upload');
  if (!ok.length) {
    warnings.push('Không có dòng KT ở trạng thái đã xác nhận / đã upload.');
    return { rows: [], warnings };
  }
  const rows: AdjustRow[] = ok
    .map((l) => ({
      id: `adj_${l.id}`,
      originalMaHang: l.maHang,
      maHang: l.maHang,
      maVach: l.maVach || '',
      tenHang: l.ten || '',
      dvt: l.dvt || '-',
      slHeThong: Number(l.qtyHeThong) || 0,
      slThucTe: Number(l.qtyDeXuat) || 0,
      soLo: '',
      hanSuDung: '',
      userName: l.createdBy || '',
      location: '',
      nguon: 'DB:adjust_lines',
      excluded: false,
    }))
    .sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi'));
  warnings.push(`Đã nạp ${rows.length} dòng từ kế toán đã xác nhận.`);
  return { rows, warnings };
}

/** Tạo 1 file MISA (≤ 200 dòng data) đúng cấu trúc mẫu nhập khẩu kiểm kê 1 phần */
export function buildMisaWorkbook(rows: AdjustRow[], opts?: { title?: string }): XLSX.WorkBook {
  const title = opts?.title || 'DANH MỤC HÀNG HÓA KIỂM KÊ 1 PHẦN';
  const header = [
    'Mã hàng hóa (*)',
    'Mã vạch',
    'Tên hàng hóa',
    'Số lô',
    'Hạn sử dụng',
    'Đơn vị tính (*)',
    'Số lượng tồn thực tế (*)',
  ];
  const note1 = [
    'Không bắt buộc nhập đồng thời cột Mã vạch và cột Mã SKU',
    '',
    '',
    '',
    '',
    'Bắt buộc',
    'Bắt buộc',
  ];
  const note2 = [
    '',
    '',
    'Nhập tên của hàng hóa kiểm kê',
    'Nhập số lô của hàng hóa kiểm kê',
    'Nhập hạn sử dụng của hàng hóa kiểm kê ',
    'Nhập đơn vị tính của hàng hóa kiểm kê',
    'Nhập số lượng tồn thực tế của hàng hóa kiểm kê',
  ];

  const dataRows = rows.map((r) => {
    // Theo hướng dẫn: có mã hàng thì để trống mã vạch (tránh nhập đồng thời)
    const maHang = r.maHang.trim();
    const maVach = maHang ? '' : r.maVach.trim();
    return [
      maHang,
      maVach,
      r.tenHang || '',
      r.soLo || '',
      r.hanSuDung || '',
      r.dvt || '-',
      Number.isFinite(r.slThucTe) ? r.slThucTe : 0,
    ];
  });

  const aoa = [[title], header, note1, note2, ...dataRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 14 },
    { wch: 40 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
  ];

  const guide = XLSX.utils.aoa_to_sheet([
    ['STT', 'Tên trường', 'Hướng dẫn'],
    ['', 'Lưu ý: Vui lòng chọn loại kiểm kê trước khi thực hiện tải file mẫu để lấy đúng mẫu nhập khẩu', ''],
    [
      1,
      'Mã hàng hóa',
      'Không bắt buộc nhập đồng thời cột Mã vạch và cột Mã SKU\nBỏ trống cột Mã SKU nếu nhập cột Mã vạch\nBỏ trống cột Mã vạch nếu nhập cột Mã SKU',
    ],
    [2, 'Mã vạch ', ''],
    [3, 'Tên hàng hóa ', 'Nhập tên của hàng hóa. Có thể không nhập tên hàng hóa chỉ cần nhập mã'],
    [4, 'Số lô', 'Bắt buộc nhập nếu hàng hóa thiết lập Bắt buộc nhập thông tin Lô/Hạn sử dụng.'],
    [5, 'Hạn sử dụng', 'Nhập hạn sử dụng của hàng hóa theo lô'],
    [
      7,
      'Đơn vị tính (*)',
      'Bắt buộc nhập: Nhập đúng đơn vị tính sẵn có của hàng hóa. Hệ thống không hỗ trợ thêm mới đơn vị tính với file nhập khẩu này',
    ],
    [
      8,
      'Số lượng tồn thực tế (*)',
      'Bắt buộc nhập: Nhập số lượng tồn thực tế của hàng hóa kiểm kê theo đúng đơn vị tính và lô/hạn sử dụng.',
    ],
  ]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Nhập khẩu kiểm kê 1 phần');
  XLSX.utils.book_append_sheet(wb, guide, 'Hướng dẫn nhập khẩu');
  return wb;
}

export function chunkRows<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out.length ? out : [[]];
}

export function misaFileName(storeLabel: string, part: number, total: number): string {
  const slug = storeLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${slug || 'kiem_ke'}_misa_${stamp}_p${part}of${total}.xlsx`;
}
