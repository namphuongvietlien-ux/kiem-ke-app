/**
 * Workbook rà soát bảng điều chuyển Q7↔CN (không phải file lệnh MISA).
 * Gồm đủ cột bảng UI + đơn giá / tiền theo từng bucket.
 */
import * as XLSX from 'xlsx';
import type { TransferRow } from '@/lib/misa-dieu-chuyen';
import { transferSummary } from '@/lib/misa-dieu-chuyen';

export type TransferPriceMap = Record<string, number | null | undefined>;

export type TransferReviewRow = TransferRow & {
  donGia: number | null;
  tienQ7ToCn: number | null;
  tienCnToQ7: number | null;
  /** Tiền phần còn lại (dấu theo conLai) */
  tienConLai: number | null;
  trangThaiXuat: string;
};

export type TransferMoneyBucket = {
  sku: number;
  qty: number;
  tien: number | null;
  thieuGia: number;
};

export type TransferMoneyTotals = {
  q7ToCn: TransferMoneyBucket;
  cnToQ7: TransferMoneyBucket;
  conLai: TransferMoneyBucket;
  /** |tiền Q7→CN| + |tiền CN→Q7| + |tiền còn lại| (chỉ dòng có giá) */
  tongTuyetDoi: number | null;
  coGia: number;
  thieuGia: number;
  activeSku: number;
};

function moneyOrNull(qty: number, donGia: number | null): number | null {
  if (donGia == null || !Number.isFinite(donGia)) return null;
  if (Math.abs(qty) < 0.0001) return 0;
  return qty * donGia;
}

export function transferRowStatus(
  r: TransferRow,
  opts: { stockApplied: boolean; inMisaCatalog: boolean | null }
): string {
  if (r.excluded) return 'Bỏ khỏi xuất';
  if (!opts.stockApplied) return 'Chưa tồn HT';
  if (opts.inMisaCatalog === false) return 'Ngoài DM MISA';
  if (opts.inMisaCatalog === null) return 'Chưa DM MISA';
  if (Math.abs(r.conLai) > 0.0001) return 'Còn lại';
  if (r.qtyQ7ToCn > 0 || r.qtyCnToQ7 > 0) return 'Đã phủ bằng ĐC';
  return 'Không lệch / 0';
}

export function enrichTransferReviewRows(
  rows: TransferRow[],
  opts: {
    prices?: TransferPriceMap;
    stockApplied: boolean;
    /** null = chưa upload DM; Set = allow-list */
    misaAllowSet?: Set<string> | null;
  }
): TransferReviewRow[] {
  const prices = opts.prices || {};
  return rows.map((r) => {
    const ma = r.maHang.trim();
    const raw = prices[ma];
    const donGia = raw != null && Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : null;
    const inMisa =
      opts.misaAllowSet == null ? null : ma !== '' && opts.misaAllowSet.has(ma);
    return {
      ...r,
      donGia,
      tienQ7ToCn: moneyOrNull(r.qtyQ7ToCn, donGia),
      tienCnToQ7: moneyOrNull(r.qtyCnToQ7, donGia),
      tienConLai: moneyOrNull(r.conLai, donGia),
      trangThaiXuat: transferRowStatus(r, {
        stockApplied: opts.stockApplied,
        inMisaCatalog: inMisa,
      }),
    };
  });
}

function emptyBucket(): TransferMoneyBucket {
  return { sku: 0, qty: 0, tien: 0, thieuGia: 0 };
}

function finalizeBucket(b: TransferMoneyBucket): TransferMoneyBucket {
  if (b.sku === 0) return { ...b, tien: null };
  if (b.thieuGia === b.sku) return { ...b, tien: null };
  return b;
}

/** Tổng tiền theo bucket trên dòng đang active (không excluded). */
export function sumTransferMoney(rows: TransferReviewRow[]): TransferMoneyTotals {
  const active = rows.filter((r) => !r.excluded);
  const q7 = emptyBucket();
  const cn = emptyBucket();
  const left = emptyBucket();
  let coGia = 0;
  let thieuGia = 0;

  for (const r of active) {
    if (r.donGia != null) coGia++;
    else thieuGia++;

    if (r.qtyQ7ToCn > 0.0001) {
      q7.sku++;
      q7.qty += r.qtyQ7ToCn;
      if (r.tienQ7ToCn == null) q7.thieuGia++;
      else q7.tien = (q7.tien || 0) + r.tienQ7ToCn;
    }
    if (r.qtyCnToQ7 > 0.0001) {
      cn.sku++;
      cn.qty += r.qtyCnToQ7;
      if (r.tienCnToQ7 == null) cn.thieuGia++;
      else cn.tien = (cn.tien || 0) + r.tienCnToQ7;
    }
    if (Math.abs(r.conLai) > 0.0001) {
      left.sku++;
      left.qty += Math.abs(r.conLai);
      if (r.tienConLai == null) left.thieuGia++;
      else left.tien = (left.tien || 0) + r.tienConLai;
    }
  }

  const q7f = finalizeBucket(q7);
  const cnf = finalizeBucket(cn);
  const leftf = finalizeBucket(left);

  let tongTuyetDoi: number | null = null;
  if (q7f.tien != null || cnf.tien != null || leftf.tien != null) {
    tongTuyetDoi =
      Math.abs(q7f.tien || 0) + Math.abs(cnf.tien || 0) + Math.abs(leftf.tien || 0);
  }

  return {
    q7ToCn: q7f,
    cnToQ7: cnf,
    conLai: leftf,
    tongTuyetDoi,
    coGia,
    thieuGia,
    activeSku: active.length,
  };
}

function sheetFromObjects(rows: Record<string, unknown>[]) {
  return XLSX.utils.json_to_sheet(rows.length ? rows : [{}]);
}

export function transferReviewFileName(storeLabel: string): string {
  const slug = storeLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `BangDieuChuyen_${slug || 'CN'}_${stamp}.xlsx`;
}

/**
 * Excel rà soát: TongHop + BangDayDu (+ sheet tách Q7→CN / CN→Q7 / ConLai).
 * Không thay file lệnh điều chuyển MISA.
 */
export function buildTransferReviewWorkbook(opts: {
  storeLabel: string;
  sessionName?: string;
  stockApplied: boolean;
  misaCatalogReady: boolean;
  rows: TransferReviewRow[];
}): XLSX.WorkBook {
  const { storeLabel, sessionName, stockApplied, misaCatalogReady, rows } = opts;
  const active = rows.filter((r) => !r.excluded);
  const qtySum = transferSummary(rows);
  const money = sumTransferMoney(rows);
  const wb = XLSX.utils.book_new();

  const tongHop = XLSX.utils.aoa_to_sheet([
    ['Kho / nhãn', storeLabel],
    ['Đợt', sessionName || '—'],
    ['Đã gắn tồn HT', stockApplied ? 'Có' : 'Chưa'],
    ['Đã DM MISA', misaCatalogReady ? 'Có' : 'Chưa'],
    [],
    ['Chỉ số SL', 'SKU', 'Số lượng'],
    ['Tổng mã (không bỏ)', qtySum.total, ''],
    ['Q7 → CN', qtySum.q7ToCnSku, qtySum.q7ToCnQty],
    ['CN → Q7', qtySum.cnToQ7Sku, qtySum.cnToQ7Qty],
    ['Còn lại (chưa phủ hết)', qtySum.unresolvedSku, ''],
    [],
    ['Chỉ số tiền (đơn giá web nếu có)', 'SKU', 'Tiền (đ)', 'Thiếu giá'],
    [
      'Q7 → CN',
      money.q7ToCn.sku,
      money.q7ToCn.tien ?? '',
      money.q7ToCn.thieuGia,
    ],
    [
      'CN → Q7',
      money.cnToQ7.sku,
      money.cnToQ7.tien ?? '',
      money.cnToQ7.thieuGia,
    ],
    [
      'Còn lại (tiền có dấu ±)',
      money.conLai.sku,
      money.conLai.tien ?? '',
      money.conLai.thieuGia,
    ],
    ['Tổng |tiền| các bucket (có giá)', '', money.tongTuyetDoi ?? '', ''],
    ['Mã có đơn giá / thiếu giá', money.coGia, '', money.thieuGia],
    [],
    [
      'Ghi chú',
      'File này để rà soát bảng điều chuyển. File lệnh MISA xuất riêng bằng nút Q7→CN / CN→Q7 trên UI.',
    ],
  ]);
  tongHop['!cols'] = [{ wch: 36 }, { wch: 14 }, { wch: 18 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, tongHop, 'TongHop');

  const mapDetail = (r: TransferReviewRow) => ({
    'Mã hàng': r.maHang,
    'Mã gốc': r.originalMaHang !== r.maHang ? r.originalMaHang : '',
    'Tên hàng': r.tenHang,
    ĐVT: r.dvt,
    'Chênh lệch': r.chenhLechKiemKe ?? '',
    'Tồn CN mới nhất': r.tonChiNhanh ?? '',
    'Tồn Q7': r.tonQ7 ?? '',
    'Q7→CN': r.qtyQ7ToCn || '',
    'CN→Q7': r.qtyCnToQ7 || '',
    'Kết quả / còn lại': r.conLai,
    'Đơn giá': r.donGia ?? '',
    'Tiền Q7→CN': r.tienQ7ToCn ?? '',
    'Tiền CN→Q7': r.tienCnToQ7 ?? '',
    'Tiền còn lại ±': r.tienConLai ?? '',
    'Trạng thái': r.trangThaiXuat,
    Nguồn: r.nguon,
    'Người đếm': r.userName,
    'Bỏ khỏi xuất': r.excluded ? 'Có' : '',
  });

  XLSX.utils.book_append_sheet(wb, sheetFromObjects(active.map(mapDetail)), 'BangDayDu');

  const q7Sheet = active.filter((r) => r.qtyQ7ToCn > 0.0001).map(mapDetail);
  const cnSheet = active.filter((r) => r.qtyCnToQ7 > 0.0001).map(mapDetail);
  const leftSheet = active.filter((r) => Math.abs(r.conLai) > 0.0001).map(mapDetail);
  XLSX.utils.book_append_sheet(wb, sheetFromObjects(q7Sheet), 'Q7_to_CN');
  XLSX.utils.book_append_sheet(wb, sheetFromObjects(cnSheet), 'CN_to_Q7');
  XLSX.utils.book_append_sheet(wb, sheetFromObjects(leftSheet), 'ConLai');

  return wb;
}
