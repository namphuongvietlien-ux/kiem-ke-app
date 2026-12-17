import * as XLSX from 'xlsx';
import { openHtmlPrintWindow } from '@/lib/browser-export';
import type { ExportCountRow, ExportReportRow, ExportSessionInfo } from '@/lib/export-report';
import {
  buildBienBanLinesForLocation,
  filterCountsByLocation,
  listBienBanLocations,
} from '@/lib/bien-ban';
import { classifyProductKind, type ProductKindBucket } from '@/lib/product-kind';
import { findStore } from '@/lib/stores';
import { buildKhopKhoTotals, type KhopKhoTotals } from '@/lib/khop-kho';
import { CHUA_KIEM_TINH_THIEU_NOTE } from '@/lib/uncounted-shortage';

/** Nhóm nguyên nhân — khớp sheet Giải trình / DanhMuc (dùng cho COUNTIF). */
export const BIEN_BAN_NHOM_NGUYEN_NHAN = [
  'Sai đơn vị tính / quy đổi',
  'Điều chuyển chưa ghi nhận',
  'Xuất cho dịch vụ/điều trị chưa trừ kho',
  'Nhập/xuất nhầm mã',
  'Bán hàng chưa ghi nhận/sai hóa đơn',
  'Hàng hỏng/hết hạn chưa xử lý',
  'Đếm sai - cần kiểm lại',
  'Mất hàng/chưa xác định',
] as const;

/** Mặc định ops cho thuốc / vật tư → chảy vào cột giải trình mẫu K9. */
export const THUOC_VATTU_DEFAULT_NHOM: (typeof BIEN_BAN_NHOM_NGUYEN_NHAN)[number] =
  'Xuất cho dịch vụ/điều trị chưa trừ kho';
export const THUOC_VATTU_DEFAULT_GIAI_TRINH =
  'Hàng có xuất vật tư; kế toán xuất sau';

/** Phương án đề xuất — khớp sheet Giải trình / DanhMuc. */
export const BIEN_BAN_PHUONG_AN = [
  'Điều chỉnh dữ liệu (lỗi hệ thống)',
  'Điều chuyển (có chứng từ)',
  'Kiểm đếm lại',
  'Hủy hàng (hỏng/hết hạn)',
  'Ghi nhận hao hụt',
  'Bồi thường',
] as const;

export type BienBanLineNote = {
  maHang: string;
  isOutside: boolean;
  nhomNguyenNhan: string;
  giaiTrinhCh: string;
  phuongAn: string;
  soChungTu: string;
  ghiChuKho: string;
};

export type BienBanMetaForm = {
  soBb: string;
  diaChi: string;
  ngayKiem: string;
  gioKiem: string;
  phamVi: string;
  cutOff: string;
  chungTuCuoi: string;
  tenGiamSat: string;
  tenQlCh: string;
  tenNvKiem: string;
  tenKetoan: string;
  nguoiGiaiTrinh: string;
  ngayGui: string;
  nguyenNhanChinh: string;
  bienPhap1: string;
  bienPhap2: string;
  bienPhap3: string;
  deXuatTrachNhiem: string;
};

export type BienBanDetailRow = {
  maHang: string;
  tenHang: string;
  dvt: string;
  tonHeThong: number;
  tonThucTe: number | null;
  giaVon: number | null;
  isOutside: boolean;
  /** Chưa kiểm trong DM — K9 điền A=0 và tính thiếu. */
  chuaKiem?: boolean;
  note: BienBanLineNote;
};

export const emptyBienBanMeta = (): BienBanMetaForm => ({
  soBb: '',
  diaChi: '',
  ngayKiem: '',
  gioKiem: '',
  phamVi: '',
  cutOff: '',
  chungTuCuoi: '',
  tenGiamSat: '',
  tenQlCh: '',
  tenNvKiem: '',
  tenKetoan: '',
  nguoiGiaiTrinh: '',
  ngayGui: '',
  nguyenNhanChinh: '',
  bienPhap1: '',
  bienPhap2: '',
  bienPhap3: '',
  deXuatTrachNhiem: '',
});

const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const fmt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '';

const noteKey = (maHang: string, isOutside: boolean) => `${isOutside ? '1' : '0'}|${maHang}`;

export function emptyLineNote(maHang: string, isOutside: boolean): BienBanLineNote {
  return {
    maHang,
    isOutside,
    nhomNguyenNhan: '',
    giaiTrinhCh: '',
    phuongAn: '',
    soChungTu: '',
    ghiChuKho: '',
  };
}

/** Điền lý do mặc định thuốc/vật tư nếu ô giải trình còn trống (không đè bản đã lưu/sửa). */
export function applyThuocVattuDefaultNote(
  note: BienBanLineNote,
  productKind: ProductKindBucket | null | undefined
): BienBanLineNote {
  if (productKind !== 'thuoc_vattu') return note;
  return {
    ...note,
    nhomNguyenNhan: note.nhomNguyenNhan.trim() || THUOC_VATTU_DEFAULT_NHOM,
    giaiTrinhCh: note.giaiTrinhCh.trim() || THUOC_VATTU_DEFAULT_GIAI_TRINH,
  };
}

export function defaultMetaForScope(opts: {
  store: string;
  storeLabel: string;
  session: ExportSessionInfo | null;
  location: string;
  locationLabel?: string;
  counts: ExportCountRow[];
}): BienBanMetaForm {
  const storeInfo = findStore(opts.store);
  const atLoc =
    opts.location === '__ALL__' || opts.location == null
      ? opts.counts
      : filterCountsByLocation(opts.counts, opts.location);
  const first = atLoc[0]?.time || '';
  const last = atLoc.length ? atLoc[atLoc.length - 1].time : '';
  const isAll = !opts.location || opts.location === '__ALL__';
  const locLabel =
    opts.locationLabel ||
    (isAll ? 'Toàn cửa hàng / kho' : opts.location.trim() ? opts.location : '(Không có vị trí)');

  return {
    ...emptyBienBanMeta(),
    soBb: `......../BBKK-${storeInfo?.code || slug(opts.storeLabel)}`,
    diaChi: storeInfo?.address || '',
    ngayKiem: opts.session?.openedAt
      ? new Date(opts.session.openedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
      : '',
    gioKiem: first && last ? `${first} → ${last}` : first || '',
    phamVi: isAll ? 'Toàn bộ hàng hóa tại cửa hàng / kho' : `Vị trí: ${locLabel}`,
    cutOff: fmt(opts.session?.stockTakenAt),
    tenNvKiem: [...new Set(atLoc.map((c) => c.userName).filter(Boolean))].join(', '),
  };
}

/** Ghép dòng Chi tiết từ báo cáo toàn CN hoặc theo vị trí. */
export function buildBienBanDetailRows(opts: {
  mode: 'branch' | 'location';
  location?: string;
  rows: ExportReportRow[];
  counts: ExportCountRow[];
  giaVonByMa?: Record<string, number | null | undefined>;
  notesByKey?: Record<string, BienBanLineNote>;
  /** Phân loại thuốc/vật tư theo mã — dùng auto lý do mặc định. */
  productKindByMa?: Record<string, ProductKindBucket | null | undefined>;
  /** Meta thô để classify khi chưa có productKindByMa. */
  kindMetaByMa?: Record<
    string,
    { categoryGroup?: string | null; skuIndustry?: string | null; nhom?: string | null }
  >;
}): BienBanDetailRow[] {
  const notes = opts.notesByKey || {};
  const gia = opts.giaVonByMa || {};
  const kindOf = (ma: string): ProductKindBucket => {
    const direct = opts.productKindByMa?.[ma];
    if (direct) return direct;
    const m = opts.kindMetaByMa?.[ma];
    return classifyProductKind({
      categoryGroup: m?.categoryGroup,
      skuIndustry: m?.skuIndustry,
      nhom: m?.nhom,
    });
  };

  if (opts.mode === 'location') {
    const atLoc = filterCountsByLocation(opts.counts, opts.location || '');
    const lines = buildBienBanLinesForLocation(atLoc);
    return lines.map((l) => {
      const key = noteKey(l.maHang, l.ngoaiDanhMuc);
      const n = notes[key] || emptyLineNote(l.maHang, l.ngoaiDanhMuc);
      return {
        maHang: l.maHang,
        tenHang: l.tenHang,
        dvt: l.dvt,
        tonHeThong: l.tonSo,
        tonThucTe: l.thucTe,
        giaVon: gia[l.maHang] ?? null,
        isOutside: l.ngoaiDanhMuc,
        chuaKiem: false,
        note: applyThuocVattuDefaultNote(n, kindOf(l.maHang)),
      };
    });
  }

  return opts.rows.map((r) => {
    const key = noteKey(r.maHang, r.ngoaiDanhMuc);
    const n = notes[key] || emptyLineNote(r.maHang, r.ngoaiDanhMuc);
    const uncounted = !r.daKiem && !r.ngoaiDanhMuc;
    // Toàn chi nhánh: chưa kiểm → A=0 để công thức K9 (G/I/J) tính Thiếu / GT CL.
    const tonThucTe = uncounted ? 0 : r.slThucTe;
    const note = applyThuocVattuDefaultNote(n, kindOf(r.maHang));
    if (uncounted && !note.ghiChuKho.trim()) {
      note.ghiChuKho = CHUA_KIEM_TINH_THIEU_NOTE;
    }
    return {
      maHang: r.maHang,
      tenHang: r.tenHang,
      dvt: r.dvt,
      tonHeThong: r.slHeThong,
      tonThucTe,
      giaVon: gia[r.maHang] ?? null,
      isOutside: r.ngoaiDanhMuc,
      chuaKiem: uncounted,
      note,
    };
  });
}

/** Tổng hợp khớp kho từ dòng Chi tiết K9 (A đã điền, kể cả chưa kiểm = 0). */
export function khopKhoFromBienBanDetails(details: BienBanDetailRow[]): KhopKhoTotals {
  return buildKhopKhoTotals(
    details.map((d) => {
      const uncounted = Boolean(d.chuaKiem);
      const a = d.tonThucTe;
      let trangThai = '';
      if (d.isOutside) trangThai = 'Ngoài danh mục';
      else if (uncounted || a == null) trangThai = 'Chưa kiểm';
      else {
        const diff = a - d.tonHeThong;
        trangThai = Math.abs(diff) <= 0.001 ? 'Khớp' : diff > 0 ? 'Dư hàng' : 'Thiếu hàng';
      }
      return {
        slHeThong: d.tonHeThong,
        slThucTe: uncounted ? null : d.tonThucTe,
        daKiem: !uncounted && d.tonThucTe != null,
        ngoaiDanhMuc: d.isOutside,
        trangThai,
        giaVon: d.giaVon,
      };
    })
  );
}

function setCell(ws: XLSX.WorkSheet, addr: string, value: string | number | null | undefined) {
  if (value === null || value === undefined || value === '') {
    // giữ ô trống — không xóa công thức ô khác
    if (ws[addr] && !(ws[addr] as XLSX.CellObject).f) delete ws[addr];
    return;
  }
  const prev = ws[addr] as XLSX.CellObject | undefined;
  if (prev?.f) return; // không đè công thức
  const t = typeof value === 'number' ? 'n' : 's';
  ws[addr] = { t, v: value };
}

/**
 * Điền mẫu official (không đổi layout/công thức G/I/J và sheet tổng hợp).
 * Chỉ ghi: Biên bản header/tên; Chi tiết A–F,H,K–O; Giải trình mục III + người gửi.
 */
export function fillBienBanTemplateWorkbook(opts: {
  template: ArrayBuffer | Buffer;
  storeLabel: string;
  storeCode?: string;
  meta: BienBanMetaForm;
  details: BienBanDetailRow[];
}): { workbook: XLSX.WorkBook; fileName: string } {
  const wb = XLSX.read(opts.template, { type: 'array', cellDates: true });
  const bb = wb.Sheets['Biên bản'];
  const ct = wb.Sheets['Chi tiết'];
  const gt = wb.Sheets['Giải trình'];
  if (!bb || !ct || !gt) throw new Error('File mẫu thiếu sheet Biên bản / Chi tiết / Giải trình');

  const meta = opts.meta;
  setCell(bb, 'A3', meta.soBb ? `Số: ${meta.soBb}` : `Số: ......../BBKK-${opts.storeCode || '...'}`);
  setCell(bb, 'B6', opts.storeLabel);
  setCell(bb, 'B7', meta.diaChi);
  setCell(bb, 'B8', meta.ngayKiem);
  setCell(bb, 'B9', meta.gioKiem);
  setCell(bb, 'B10', meta.phamVi);
  setCell(bb, 'B11', meta.cutOff);
  setCell(bb, 'B12', meta.chungTuCuoi);
  setCell(bb, 'B13', 'MISA eShop');

  setCell(bb, 'A17', meta.tenGiamSat);
  setCell(bb, 'A18', meta.tenQlCh);
  setCell(bb, 'A19', meta.tenNvKiem);
  setCell(bb, 'A20', meta.tenKetoan);

  // Chi tiết: tối đa 2048 dòng dữ liệu (công thức sẵn hàng 2..2049)
  const max = Math.min(opts.details.length, 2048);
  for (let i = 0; i < max; i++) {
    const r = opts.details[i];
    const row = i + 2; // Excel 1-based; header row 1
    setCell(ct, `A${row}`, i + 1);
    setCell(ct, `B${row}`, r.maHang);
    setCell(ct, `C${row}`, r.tenHang);
    setCell(ct, `D${row}`, r.dvt);
    setCell(ct, `E${row}`, r.tonHeThong);
    if (r.tonThucTe == null) {
      // Chỉ còn khi phạm vi vị trí / dòng không có A — công thức J = "Chưa đếm"
      if (ct[`F${row}`] && !(ct[`F${row}`] as XLSX.CellObject).f) delete ct[`F${row}`];
    } else {
      setCell(ct, `F${row}`, r.tonThucTe);
    }
    if (r.giaVon != null && !Number.isNaN(r.giaVon)) setCell(ct, `H${row}`, r.giaVon);
    else if (ct[`H${row}`] && !(ct[`H${row}`] as XLSX.CellObject).f) delete ct[`H${row}`];

    setCell(ct, `K${row}`, r.note.nhomNguyenNhan);
    setCell(ct, `L${row}`, r.note.giaiTrinhCh);
    setCell(ct, `M${row}`, r.note.phuongAn);
    setCell(ct, `N${row}`, r.note.soChungTu);
    setCell(ct, `O${row}`, r.note.ghiChuKho);
  }

  setCell(gt, 'B5', meta.nguoiGiaiTrinh);
  setCell(gt, 'B6', meta.ngayGui);
  setCell(gt, 'B35', meta.nguyenNhanChinh);
  setCell(gt, 'B36', meta.bienPhap1);
  setCell(gt, 'B37', meta.bienPhap2);
  setCell(gt, 'B38', meta.bienPhap3);
  setCell(gt, 'B39', meta.deXuatTrachNhiem);

  const scope = slug(meta.phamVi || 'ToanCN').slice(0, 24);
  const fileName = `BienBanKiemKe_${slug(opts.storeLabel)}_${scope || 'CN'}.xlsx`;
  return { workbook: wb, fileName };
}

export async function loadBienBanTemplateBuffer(baseUrl?: string): Promise<ArrayBuffer> {
  if (typeof window !== 'undefined') {
    const res = await fetch(`${baseUrl || ''}/templates/mau-bien-ban-k9.xlsx`);
    if (!res.ok) throw new Error('Không tải được file mẫu biên bản');
    return res.arrayBuffer();
  }
  const fs = await import('fs/promises');
  const path = await import('path');
  const p = path.join(process.cwd(), 'public/templates/mau-bien-ban-k9.xlsx');
  const buf = await fs.readFile(p);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/** HTML bám mẫu K9 (Biên bản + Chi tiết + Giải trình) — dùng in A4 / xuất PDF. */
export function buildBienBanPrintHtml(opts: {
  storeLabel: string;
  meta: BienBanMetaForm;
  details: BienBanDetailRow[];
  locationLabel?: string;
  /** true = mở hộp thoại in ngay (In A4 / Lưu PDF). */
  autoPrint?: boolean;
  modeLabel?: string;
}): string {
  const escape = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const rows = opts.details
    .map((r, i) => {
      const a = r.tonThucTe;
      const b = r.tonHeThong;
      const diff = a == null ? '' : a - b;
      const ketQua = a == null ? 'Chưa đếm' : Math.abs(diff as number) <= 0.001 ? 'Khớp' : (diff as number) > 0 ? 'Thừa' : 'Thiếu';
      const giaTri =
        a == null || r.giaVon == null || diff === '' ? '' : (diff as number) * (r.giaVon as number);
      return `<tr>
        <td class="c">${i + 1}</td>
        <td>${escape(r.maHang)}</td>
        <td>${escape(r.tenHang)}</td>
        <td class="c">${escape(r.dvt)}</td>
        <td class="n">${escape(b)}</td>
        <td class="n">${a == null ? '' : escape(a)}</td>
        <td class="n">${escape(diff)}</td>
        <td class="n">${r.giaVon == null ? '' : escape(r.giaVon)}</td>
        <td class="n">${giaTri === '' ? '' : escape(giaTri)}</td>
        <td class="c">${ketQua}</td>
        <td>${escape(r.note.nhomNguyenNhan)}</td>
        <td>${escape(r.note.giaiTrinhCh)}</td>
        <td>${escape(r.note.phuongAn)}</td>
        <td>${escape(r.note.soChungTu)}</td>
        <td>${escape(r.note.ghiChuKho)}</td>
      </tr>`;
    })
    .join('');

  const m = opts.meta;
  const mode = opts.modeLabel || 'In / PDF';
  const auto = opts.autoPrint !== false;
  const recap = khopKhoFromBienBanDetails(opts.details);
  const fmtMoney = (n: number | null | undefined) =>
    n == null || !Number.isFinite(n) ? '—' : `${Math.round(n).toLocaleString('vi-VN')}đ`;
  const fmtQty = (n: number | null | undefined) =>
    n == null || !Number.isFinite(n) ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1);
  const recapRow = (label: string, b: { skus: number; qty: number; value: number | null }) =>
    `<tr><td>${escape(label)}</td><td class="n">${b.skus}</td><td class="n">${escape(fmtQty(b.qty))}</td><td class="n">${escape(fmtMoney(b.value))}</td></tr>`;
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"/>
<title>Biên bản kiểm kê K9 — ${escape(opts.storeLabel)}</title>
<style>
  @page { size: A4; margin: 10mm 8mm; }
  body { font-family: "Times New Roman", Times, serif; font-size: 10.5px; color: #111; margin: 0; }
  h1 { text-align: center; font-size: 15px; margin: 4px 0; text-transform: uppercase; }
  .company { text-align: center; font-size: 11px; }
  .so { text-align: center; margin-bottom: 8px; }
  .meta td { padding: 1px 4px; vertical-align: top; }
  .meta td.l { font-weight: bold; width: 38%; }
  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 6px; }
  table.grid th, table.grid td { border: 1px solid #222; padding: 1px 2px; word-wrap: break-word; }
  table.grid th { background: #eee; font-size: 9px; }
  td.c { text-align: center; } td.n { text-align: right; }
  .sign { display: flex; justify-content: space-between; margin-top: 18px; page-break-inside: avoid; }
  .sign div { width: 24%; text-align: center; font-size: 10px; }
  .sign .space { height: 42px; }
  .section { font-weight: bold; margin-top: 10px; }
  .page-break { page-break-before: always; }
  @media print { .noprint { display: none !important; } }
</style></head><body>
<div class="noprint" style="margin-bottom:10px;padding:10px;background:#f7f7f7;border:1px solid #ccc">
  <button type="button" onclick="window.print()" style="padding:8px 14px;font-weight:bold">${escape(mode)}</button>
  <span style="margin-left:8px;color:#333">Khổ A4 theo mẫu K9 · chọn <strong>Save as PDF / Lưu thành PDF</strong> · tắt Headers/Footers URL</span>
</div>
<div class="company">CÔNG TY TNHH K9 VET - 269A Lê Văn Lương, P. Tân Hưng, TP. Hồ Chí Minh</div>
<h1>Biên bản kiểm kê hàng hóa</h1>
<div class="so">${escape(m.soBb ? `Số: ${m.soBb}` : 'Số: ......../BBKK-...')}</div>
<p class="section">I. THÔNG TIN CHUNG</p>
<table class="meta">
  <tr><td class="l">Cửa hàng</td><td>${escape(opts.storeLabel)}</td></tr>
  <tr><td class="l">Địa chỉ</td><td>${escape(m.diaChi)}</td></tr>
  <tr><td class="l">Ngày kiểm kê</td><td>${escape(m.ngayKiem)}</td></tr>
  <tr><td class="l">Giờ bắt đầu - giờ kết thúc</td><td>${escape(m.gioKiem)}</td></tr>
  <tr><td class="l">Phạm vi kiểm kê</td><td>${escape(m.phamVi)}</td></tr>
  <tr><td class="l">Thời điểm chốt số liệu hệ thống (cut-off)</td><td>${escape(m.cutOff)}</td></tr>
  <tr><td class="l">Chứng từ bán/xuất cuối cùng trước cut-off</td><td>${escape(m.chungTuCuoi)}</td></tr>
  <tr><td class="l">Nguồn số liệu hệ thống</td><td>MISA eShop</td></tr>
</table>
<p class="section">II. THÀNH PHẦN THAM GIA</p>
<table class="grid" style="table-layout:auto">
  <tr><th>Họ và tên</th><th>Chức danh</th><th>Vai trò khi kiểm kê</th></tr>
  <tr><td>${escape(m.tenGiamSat)}</td><td>Giám sát kho vận</td><td>Chủ trì, đối chiếu số liệu</td></tr>
  <tr><td>${escape(m.tenQlCh)}</td><td>Quản lý cửa hàng</td><td>Xác nhận số thực tế</td></tr>
  <tr><td>${escape(m.tenNvKiem)}</td><td>Nhân viên cửa hàng</td><td>Kiểm đếm</td></tr>
  <tr><td>${escape(m.tenKetoan)}</td><td>Kế toán (nếu có)</td><td>Chứng kiến</td></tr>
</table>
<p class="section">III. KẾT QUẢ TỔNG HỢP</p>
<p>Mã chưa kiểm trong danh mục được tính thiếu hàng (tồn thực tế A = 0). Khớp kho = giá trị tồn các mã khớp (A ≈ B).</p>
<table class="grid" style="table-layout:auto">
  <tr><th>Chỉ tiêu</th><th>Số SKU</th><th>Số lượng</th><th>Tiền (giá vốn)</th></tr>
  ${recapRow('Khớp kho', recap.match)}
  ${recapRow('Dư hàng', recap.surplus)}
  ${recapRow('Thiếu hàng (gồm chưa kiểm)', recap.shortage)}
</table>
<p>Trong thiếu: ${recap.uncountedAsShortage} mã chưa kiểm · SL ${escape(fmtQty(recap.uncountedAsShortageQty))} · ${escape(fmtMoney(recap.uncountedAsShortageValue))}. Ngoài DM: ${recap.outside} mã (không vào khớp / dư / thiếu).</p>
<p class="section">IV. XÁC NHẬN CỦA CÁC BÊN</p>
<p>Các bên xác nhận số lượng thực tế (A) tại phụ lục Chi tiết là đúng kết quả kiểm đếm. Phụ lục in toàn bộ và ký nháy từng trang. Biên bản lập thành 02 bản. Giải trình (nhóm nguyên nhân / giải trình CH) đã điền sẵn — chỉ in và ký.</p>
<div class="sign">
  <div><strong>GIÁM SÁT KHO VẬN</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
  <div><strong>QUẢN LÝ CỬA HÀNG</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
  <div><strong>NHÂN VIÊN KIỂM ĐẾM</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
  <div><strong>KẾ TOÁN CHỨNG KIẾN</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
</div>

<div class="page-break"></div>
<h1>Phụ lục — Chi tiết kiểm kê</h1>
<p>${escape(opts.storeLabel)}${opts.locationLabel ? ` · ${escape(opts.locationLabel)}` : ''} · ${escape(m.phamVi)}</p>
<table class="grid">
  <thead>
    <tr>
      <th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th>
      <th>Tồn HT (B)</th><th>Tồn TT (A)</th><th>CL SL</th><th>Giá vốn</th><th>GT CL</th><th>KQ</th>
      <th>Nhóm NN</th><th>Giải trình CH</th><th>P.án</th><th>Số CT</th><th>Ghi chú kho</th>
    </tr>
  </thead>
  <tbody>${rows || '<tr><td colspan="15" class="c">Chưa có dòng</td></tr>'}</tbody>
</table>

<div class="page-break"></div>
<h1>Giải trình chênh lệch kiểm kê &amp; đề xuất xử lý</h1>
<table class="meta">
  <tr><td class="l">Cửa hàng</td><td>${escape(opts.storeLabel)}</td></tr>
  <tr><td class="l">Ngày kiểm kê</td><td>${escape(m.ngayKiem)}</td></tr>
  <tr><td class="l">Người giải trình (Quản lý CH)</td><td>${escape(m.nguoiGiaiTrinh)}</td></tr>
  <tr><td class="l">Ngày gửi giải trình</td><td>${escape(m.ngayGui)}</td></tr>
</table>
<p class="section">III. GIẢI TRÌNH CỦA CỬA HÀNG</p>
<table class="grid" style="table-layout:auto">
  <tr><th>Nội dung</th><th>Chi tiết</th></tr>
  <tr><td>Nguyên nhân chính dẫn đến chênh lệch</td><td>${escape(m.nguyenNhanChinh)}</td></tr>
  <tr><td>Biện pháp khắc phục 1</td><td>${escape(m.bienPhap1)}</td></tr>
  <tr><td>Biện pháp khắc phục 2</td><td>${escape(m.bienPhap2)}</td></tr>
  <tr><td>Biện pháp khắc phục 3</td><td>${escape(m.bienPhap3)}</td></tr>
  <tr><td>Đề xuất xác định trách nhiệm (nếu có)</td><td>${escape(m.deXuatTrachNhiem)}</td></tr>
</table>
<div class="sign" style="margin-top:28px">
  <div><strong>NGƯỜI LẬP (GIÁM SÁT KHO)</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
  <div><strong>QUẢN LÝ CỬA HÀNG</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
  <div><strong>QUẢN LÝ TÀI CHÍNH</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
  <div><strong>NGƯỜI PHÊ DUYỆT</strong><div class="space"></div>(Ký, ghi rõ họ tên)</div>
</div>
${auto ? '<script>window.onload=function(){setTimeout(function(){window.print()},280)}</script>' : ''}
</body></html>`;
}

/** In HTML bám cột mẫu Chi tiết + trang ký Biên bản (A4). */
export function printBienBanFromTemplate(opts: {
  storeLabel: string;
  meta: BienBanMetaForm;
  details: BienBanDetailRow[];
  locationLabel?: string;
}) {
  openBienBanPrintWindow({ ...opts, modeLabel: 'In A4', autoPrint: true });
}

/** Xuất PDF: cùng layout mẫu K9 — hộp thoại in → «Lưu thành PDF». */
export function exportBienBanPdfFromTemplate(opts: {
  storeLabel: string;
  meta: BienBanMetaForm;
  details: BienBanDetailRow[];
  locationLabel?: string;
}) {
  openBienBanPrintWindow({
    ...opts,
    modeLabel: 'Xuất PDF (Lưu thành PDF)',
    autoPrint: true,
  });
}

function openBienBanPrintWindow(opts: {
  storeLabel: string;
  meta: BienBanMetaForm;
  details: BienBanDetailRow[];
  locationLabel?: string;
  modeLabel?: string;
  autoPrint?: boolean;
}) {
  const html = buildBienBanPrintHtml(opts);
  openHtmlPrintWindow(html, { width: 960, height: 720, title: opts.modeLabel || 'Biên bản K9' });
}

export { listBienBanLocations, filterCountsByLocation };
