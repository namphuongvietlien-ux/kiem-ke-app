import * as XLSX from 'xlsx';
import type { AdjustRow } from '@/lib/misa-kiem-ke';

/** SKU được phép xuất file nhập khẩu MISA (có trong file cập nhật thông tin hàng hóa). */
export type MisaCatalogAllowSet = Set<string>;

export type MisaCatalogSku = {
  maHang: string;
  maVach: string;
  tenHang: string;
  dvt: string;
};

export type MisaCatalogParse = {
  /** Mọi mã hàng hóa xuất hiện trong file (kể cả dòng ĐVT phụ không có tên). */
  allowSet: MisaCatalogAllowSet;
  /** Dòng sản phẩm có tên (để hiển thị / bổ sung ĐVT). */
  products: MisaCatalogSku[];
  productCount: number;
  altRowCount: number;
  fileLabel: string;
};

const fold = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const text = (v: unknown) => String(v ?? '').trim();

const cleanCode = (v: unknown): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v)) : '';
  let s = text(v);
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
};

/**
 * Đọc mẫu/file «Nhập khẩu cập nhật thông tin hàng hóa» (MISA).
 * Header: Mã hàng hóa | … | Tên hàng hóa | … | Đơn vị tính
 * Dòng có tên = SP gốc; dòng không tên + mã vạch = ĐVT phụ cùng mã.
 */
export async function parseMisaCatalogAllowFile(
  buf: ArrayBuffer,
  fileLabel = ''
): Promise<MisaCatalogParse> {
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName =
    wb.SheetNames.find((n) => /nhap.?khau|thong.?tin|hang.?hoa/i.test(fold(n))) || wb.SheetNames[0];
  if (!sheetName) throw new Error('File danh mục MISA không có sheet nào.');
  const grid = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(wb.Sheets[sheetName], {
    header: 1,
    raw: true,
    defval: '',
  }) as unknown[][];

  let headerRow = -1;
  for (let i = 0; i < Math.min(grid.length, 25); i++) {
    const cells = (grid[i] || []).map((c) => fold(text(c)));
    const hasMa = cells.some((c) => c === 'ma hang hoa' || c.startsWith('ma hang hoa'));
    const hasTen = cells.some((c) => c === 'ten hang hoa' || c.includes('ten hang hoa'));
    if (hasMa && hasTen) {
      headerRow = i;
      break;
    }
  }
  if (headerRow < 0) {
    throw new Error(
      'Không nhận ra file danh mục MISA: thiếu cột «Mã hàng hóa» và «Tên hàng hóa». Dùng mẫu Nhập khẩu cập nhật thông tin hàng hóa.'
    );
  }

  const header = (grid[headerRow] || []).map((c) => fold(text(c)));
  const iMa = header.findIndex((c) => c === 'ma hang hoa' || c.startsWith('ma hang hoa '));
  const iTen = header.findIndex((c) => c === 'ten hang hoa' || c.startsWith('ten hang hoa'));
  const iVach = header.findIndex((c) => c === 'ma vach' || c.startsWith('ma vach'));
  const iDvt = header.findIndex((c) => c === 'don vi tinh' || c.startsWith('don vi tinh'));
  if (iMa < 0) throw new Error('Không tìm thấy cột «Mã hàng hóa» trong file danh mục MISA.');

  const allowSet: MisaCatalogAllowSet = new Set();
  const products = new Map<string, MisaCatalogSku>();
  let altRowCount = 0;

  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const ma = text(row[iMa]);
    if (!ma || /^\(\d+\)$/.test(ma)) continue;
    allowSet.add(ma);
    const ten = iTen >= 0 ? text(row[iTen]) : '';
    const vach = iVach >= 0 ? cleanCode(row[iVach]) : '';
    const dvt = iDvt >= 0 ? text(row[iDvt]) : '';
    if (ten) {
      if (!products.has(ma)) {
        products.set(ma, { maHang: ma, maVach: vach, tenHang: ten, dvt: dvt || '-' });
      }
    } else if (vach) {
      altRowCount++;
      if (!products.has(ma) && dvt) {
        // Giữ ĐVT phụ nếu chưa có dòng gốc (hiếm) — vẫn đánh dấu mã tồn tại.
        products.set(ma, { maHang: ma, maVach: vach, tenHang: '', dvt: dvt || '-' });
      }
    }
  }

  if (allowSet.size === 0) {
    throw new Error('File danh mục MISA không có mã hàng hóa nào.');
  }

  return {
    allowSet,
    products: [...products.values()],
    productCount: products.size,
    altRowCount,
    fileLabel: fileLabel || sheetName,
  };
}

export function partitionAdjustByMisaCatalog<T extends { maHang: string; excluded?: boolean }>(
  rows: T[],
  allowSet: MisaCatalogAllowSet | null
): { inCatalog: T[]; missing: T[]; unknown: boolean } {
  if (!allowSet) return { inCatalog: [], missing: [], unknown: true };
  const inCatalog: T[] = [];
  const missing: T[] = [];
  for (const r of rows) {
    if (r.excluded) continue;
    const ma = (r.maHang || '').trim();
    if (ma && allowSet.has(ma)) inCatalog.push(r);
    else missing.push(r);
  }
  return { inCatalog, missing, unknown: false };
}

/** File mẫu tạo hàng trên MISA cho các mã thiếu (cùng cột chính của template cập nhật TT hàng hóa). */
export function buildMissingMisaCatalogWorkbook(
  missing: AdjustRow[],
  opts?: {
    title?: string;
    guideLines?: string[];
    /** Cột thêm sau Thương hiệu (vd. SL điều chuyển) — có thể xóa trước khi nhập khẩu tạo hàng. */
    extraHeaders?: string[];
    extraValues?: (row: AdjustRow) => (string | number)[];
  }
): XLSX.WorkBook {
  const title = opts?.title || 'Thông tin hàng hóa — mã thiếu cần tạo trên MISA trước khi xuất điều chỉnh';
  const header = [
    'Mã hàng hóa',
    'Mã hàng hóa cha',
    'Mã vạch',
    'Giá vốn',
    'Phạm vi áp dụng',
    'Danh sách cửa hàng áp dụng',
    'Tên hàng hóa',
    'Nhóm hàng hóa',
    'Đơn vị tính',
    'Giá bán',
    'Thuế suất (%)',
    'Thương hiệu',
    ...(opts?.extraHeaders || []),
  ];
  const data = missing.map((r) => [
    r.maHang.trim(),
    '',
    r.maVach || '',
    '',
    'Toàn chuỗi',
    '',
    r.tenHang || '',
    '',
    r.dvt || '-',
    '',
    '',
    '',
    ...((opts?.extraValues ? opts.extraValues(r) : []) as (string | number)[]),
  ]);
  const aoa = [
    [title, '', '', '', 'Thông tin cần cập nhật'],
    header,
    ...data,
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = header.map((h) => ({ wch: Math.max(14, h.length + 2) }));
  const guide = XLSX.utils.aoa_to_sheet([
    ['Hướng dẫn'],
    ...(
      opts?.guideLines || [
        '1. Đây là các mã lệch kiểm kê / điều chỉnh KHÔNG có trong file danh mục MISA vừa upload.',
        '2. Bổ sung đủ thông tin bắt buộc trên MISA (giá, thuế, nhóm…) rồi nhập khẩu bằng mẫu «Nhập khẩu cập nhật thông tin hàng hóa».',
        '3. Sau khi tạo hàng trên MISA, upload lại file danh mục đầy đủ rồi xuất file điều chỉnh / lệnh điều chuyển.',
        '4. File xuất điều chỉnh / lệnh điều chuyển importable chỉ gồm mã đã có trong danh mục MISA.',
      ]
    ).map((line) => [line]),
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Nhap_khau_cap_nhat_thong_tin');
  XLSX.utils.book_append_sheet(wb, guide, 'HuongDan');
  return wb;
}

export function missingCatalogFileName(storeLabel: string): string {
  const slug = storeLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${slug || 'misa'}_ma_thieu_tao_hang_${stamp}.xlsx`;
}
