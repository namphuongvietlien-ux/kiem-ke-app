/**
 * Import file «CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA» (NXTK) từ MISA.
 * Dùng để gắn cột «Nghi vấn» trên báo cáo (không đưa vào biên bản mẫu K9).
 */
import { findStore } from '@/lib/stores';
import { parseQty } from '@/lib/qty';

type Cell = string | number | boolean | null | undefined;

const text = (v: Cell): string => String(v ?? '').trim();

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const cleanCode = (v: Cell): string => {
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v)) : '';
  let s = text(v);
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s;
};

const qtyOf = (v: Cell): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v === null || v === undefined || v === '') return null;
  const n = parseQty(v);
  return Number.isFinite(n) ? n : null;
};

export type NxtkAgg = {
  maHang: string;
  tenHang: string;
  dvt: string;
  /** Tồn cuối kỳ theo dòng chứng từ mới nhất trong file (cùng kho + mã). */
  tonCuoiKy: number | null;
  tongNhap: number;
  tongXuat: number;
  soDong: number;
};

export type NxtkParseResult = {
  period: string;
  storeLabelInFile: string;
  matchedStore: string | null;
  byMa: Record<string, NxtkAgg>;
  rowCount: number;
  skuCount: number;
  warnings: string[];
};

async function readGrid(buf: ArrayBuffer): Promise<Cell[][]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buf, { type: 'array' });
  const preferred = wb.SheetNames.find((n) => /nhap xuat ton|chi tiet/i.test(fold(n)));
  const name = preferred || wb.SheetNames[0];
  if (!name) throw new Error('File Excel không có sheet nào');
  return XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' }) as Cell[][];
}

function findHeader(rows: Cell[][]): number {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = (rows[i] || []).map((c) => fold(text(c)));
    const hasMa = cells.some((c) => /^ma hang/.test(c));
    const hasDvt = cells.some((c) => /don vi tinh|^dvt$/.test(c));
    const hasCuoi = cells.some((c) => /cuoi ky/.test(c));
    if (hasMa && hasDvt && hasCuoi) return i;
  }
  return -1;
}

const colIndex = (header: Cell[], re: RegExp): number =>
  header.findIndex((c) => re.test(fold(text(c))));

/** Chuẩn hóa ĐVT để so khớp (bỏ dấu, khoảng trắng, viết thường). */
export function normalizeDvt(dvt: string): string {
  return fold(dvt).replace(/[^a-z0-9]/g, '');
}

/**
 * Đọc NXTK và gom theo mã hàng của **một kho**.
 * «Cuối kỳ» trên mỗi dòng là số dư chạy — lấy dòng cuối cùng của từng mã trong kho đó.
 */
export async function parseNxtkWorkbook(buf: ArrayBuffer, storeName: string): Promise<NxtkParseResult> {
  const grid = await readGrid(buf);
  const warnings: string[] = [];
  const title = text(grid[0]?.[0]);
  if (title && !/chi tiet nhap xuat ton kho theo hang hoa/i.test(fold(title))) {
    warnings.push('Tiêu đề sheet không khớp «CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA» — vẫn thử đọc.');
  }

  const h = findHeader(grid);
  if (h < 0) {
    throw new Error(
      'Không nhận ra file NXTK: cần cột «Mã hàng hóa», «Đơn vị tính», «Cuối kỳ - Số lượng». Dùng file «CHI TIẾT NHẬP XUẤT TỒN KHO THEO HÀNG HÓA».'
    );
  }

  const header = grid[h];
  const iKho = colIndex(header, /^ten kho|^kho$/);
  const iMa = colIndex(header, /^ma hang/);
  const iTen = colIndex(header, /^ten hang/);
  const iDvt = colIndex(header, /don vi tinh|^dvt$/);
  const iNhap = colIndex(header, /nhap kho.*so luong|^nhap/);
  const iXuat = colIndex(header, /xuat kho.*so luong|^xuat/);
  const iCuoi = colIndex(header, /cuoi ky/);

  if (iMa < 0 || iDvt < 0 || iCuoi < 0) {
    throw new Error('Thiếu cột bắt buộc (Mã hàng hóa / Đơn vị tính / Cuối kỳ) trong file NXTK.');
  }

  const wanted = findStore(storeName)?.name ?? storeName;
  const period =
    grid
      .slice(0, h)
      .map((r) => text(r?.[0]))
      .find((s) => /tu ngay/i.test(fold(s))) || '';

  type Acc = NxtkAgg & { _order: number };
  const byMa = new Map<string, Acc>();
  let rowCount = 0;
  let storeLabelInFile = '';

  for (let i = h + 1; i < grid.length; i++) {
    const row = grid[i] || [];
    const khoRaw = iKho >= 0 ? text(row[iKho]) : '';
    const ma = cleanCode(row[iMa]);
    if (!ma) continue;

    if (khoRaw) {
      const khoCanon = findStore(khoRaw)?.name ?? khoRaw;
      if (khoCanon !== wanted) continue;
      if (!storeLabelInFile) storeLabelInFile = khoRaw;
    } else if (iKho >= 0) {
      continue;
    }

    const ten = iTen >= 0 ? text(row[iTen]) : '';
    const dvt = text(row[iDvt]);
    const nhap = qtyOf(iNhap >= 0 ? row[iNhap] : null) ?? 0;
    const xuat = qtyOf(iXuat >= 0 ? row[iXuat] : null) ?? 0;
    const cuoi = qtyOf(row[iCuoi]);

    rowCount++;
    const prev = byMa.get(ma);
    if (!prev) {
      byMa.set(ma, {
        maHang: ma,
        tenHang: ten,
        dvt,
        tonCuoiKy: cuoi,
        tongNhap: nhap,
        tongXuat: xuat,
        soDong: 1,
        _order: i,
      });
    } else {
      prev.tongNhap += nhap;
      prev.tongXuat += xuat;
      prev.soDong += 1;
      if (i >= prev._order) {
        prev._order = i;
        if (cuoi != null) prev.tonCuoiKy = cuoi;
        if (dvt) prev.dvt = dvt;
        if (ten) prev.tenHang = ten;
      }
    }
  }

  if (!rowCount) {
    warnings.push(
      `Không có dòng NXTK khớp kho «${wanted}». Kiểm tra cột «Tên kho» trong file (hiện: ${storeLabelInFile || 'trống'}).`
    );
  }

  const out: Record<string, NxtkAgg> = {};
  for (const [ma, v] of byMa) {
    const { _order: _, ...rest } = v;
    out[ma] = rest;
  }

  return {
    period,
    storeLabelInFile: storeLabelInFile || wanted,
    matchedStore: rowCount ? wanted : null,
    byMa: out,
    rowCount,
    skuCount: byMa.size,
    warnings,
  };
}

export type NghiVanContext = {
  maHang: string;
  dvt: string;
  slHeThong: number;
  slThucTe: number | null;
  trangThai?: string;
  enteredDvts?: string[];
};

/**
 * Sinh một chuỗi nghi vấn ngắn cho 1 mã (cột báo cáo).
 * Ưu tiên: sai ĐVT → lệch tồn NXTK vs HT → ĐVT nhập đếm ≠ ĐVT sổ.
 */
export function buildNghiVanForSku(
  ctx: NghiVanContext,
  nxtk: NxtkAgg | undefined,
  opts?: { qtyTol?: number }
): string {
  const tol = opts?.qtyTol ?? 0.001;
  const parts: string[] = [];

  if (nxtk) {
    if (ctx.dvt && nxtk.dvt && normalizeDvt(ctx.dvt) !== normalizeDvt(nxtk.dvt)) {
      parts.push(`Sai ĐVT (KK: ${ctx.dvt} · NXTK: ${nxtk.dvt})`);
    }
    if (nxtk.tonCuoiKy != null && Number.isFinite(nxtk.tonCuoiKy)) {
      const diff = Math.abs(nxtk.tonCuoiKy - ctx.slHeThong);
      if (diff > tol) {
        parts.push(`Tồn NXTK ${nxtk.tonCuoiKy} ≠ HT ${ctx.slHeThong}`);
      }
    }
  } else if (ctx.slHeThong > tol || (ctx.slThucTe != null && Math.abs(ctx.slThucTe) > tol)) {
    parts.push('Không có trong NXTK (theo kho)');
  }

  if (ctx.enteredDvts?.length) {
    const base = normalizeDvt(ctx.dvt);
    const odd = [...new Set(ctx.enteredDvts.map((d) => d.trim()).filter(Boolean))].filter(
      (d) => normalizeDvt(d) && normalizeDvt(d) !== base
    );
    if (odd.length) {
      parts.push(`ĐVT nhập đếm: ${odd.join(', ')}`);
    }
  }

  return parts.join(' · ');
}

/** Map mã → nghi vấn cho toàn bộ dòng báo cáo. */
export function buildNghiVanMap(
  rows: NghiVanContext[],
  nxtkByMa: Record<string, NxtkAgg>,
  countsEnteredDvt?: Record<string, string[]>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const textNghi = buildNghiVanForSku(
      {
        ...r,
        enteredDvts: countsEnteredDvt?.[r.maHang] || r.enteredDvts,
      },
      nxtkByMa[r.maHang]
    );
    if (textNghi) out[r.maHang] = textNghi;
  }
  return out;
}

export function collectEnteredDvtsByMa(
  counts: { maHang: string; enteredDvt?: string; dvt?: string }[]
): Record<string, string[]> {
  const map: Record<string, Set<string>> = {};
  for (const c of counts) {
    const d = (c.enteredDvt || '').trim();
    if (!d) continue;
    if (!map[c.maHang]) map[c.maHang] = new Set();
    map[c.maHang].add(d);
  }
  const out: Record<string, string[]> = {};
  for (const [ma, set] of Object.entries(map)) out[ma] = [...set];
  return out;
}
