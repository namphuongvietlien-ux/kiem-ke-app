import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ProductKindBucket } from '@/lib/product-kind';
import { effectiveDiff, effectiveStatus, isUncountedInCatalog } from '@/lib/uncounted-shortage';

/** Dòng lệch có (hoặc chưa có) đơn giá — dùng bảng âm/dương tiền */
export type MoneyVarRow = {
  maHang: string;
  tenHang: string;
  nhom: string;
  productKind: ProductKindBucket;
  slLech: number;
  donGia: number | null;
  /** SL × đơn giá, dấu theo dư (+) / thiếu (−) */
  lechTien: number | null;
  trangThai: string;
  ngoaiDanhMuc: boolean;
};

export type MoneyTotals = {
  duongTien: number;
  amTien: number;
  /** min(|dương|, |âm|) — trần có thể cấn trừ nếu mọi mã đều có giá */
  canTruToiDa: number;
  /** Tổng giá trị các cặp đã chọn (accepted) hoặc gợi ý */
  canTruDaChon: number;
  thieuGia: number;
  coGia: number;
};

export function buildMoneyVarRows(
  rows: EnrichedReportRow[],
  opts?: { includeUncountedAsShortage?: boolean }
): MoneyVarRow[] {
  const includeUncounted = Boolean(opts?.includeUncountedAsShortage);
  const out: MoneyVarRow[] = [];
  for (const r of rows) {
    // Ngoài/trong DM do trang lọc trước.
    // Mặc định: chỉ mã đã kiểm đang lệch (cấn trừ / MISA).
    // Phân tích: chưa kiểm tính A=0 → thiếu.
    if (!r.daKiem && !(includeUncounted && isUncountedInCatalog(r))) continue;
    const status = includeUncounted ? effectiveStatus(r) : r.trangThai;
    if (status !== 'Dư hàng' && status !== 'Thiếu hàng') continue;
    const sl = includeUncounted ? (effectiveDiff(r) ?? 0) : (r.chenhLech ?? 0);
    if (Math.abs(sl) < 0.0005) continue;
    const donGia = r.giaVon;
    const lechTien = donGia != null ? sl * donGia : null;
    out.push({
      maHang: r.maHang,
      tenHang: r.tenHang,
      nhom: r.nhom,
      productKind: r.productKind,
      slLech: sl,
      donGia,
      lechTien,
      trangThai: status,
      ngoaiDanhMuc: Boolean(r.ngoaiDanhMuc),
    });
  }
  out.sort((a, b) => Math.abs(b.lechTien ?? b.slLech) - Math.abs(a.lechTien ?? a.slLech));
  return out;
}

/** SUMPRODUCT kiểu: tổng dương / tổng âm (|âm|) / trần cấn trừ */
export function sumMoneyVariance(
  rows: MoneyVarRow[],
  selectedOffsetValue = 0
): MoneyTotals {
  let duongTien = 0;
  let amTien = 0;
  let thieuGia = 0;
  let coGia = 0;
  for (const r of rows) {
    if (r.lechTien == null || r.donGia == null) {
      thieuGia++;
      continue;
    }
    coGia++;
    if (r.lechTien > 0) duongTien += r.lechTien;
    else if (r.lechTien < 0) amTien += Math.abs(r.lechTien);
  }
  return {
    duongTien,
    amTien,
    canTruToiDa: Math.min(duongTien, amTien),
    canTruDaChon: selectedOffsetValue,
    thieuGia,
    coGia,
  };
}
