import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ProductKindBucket } from '@/lib/product-kind';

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

export function buildMoneyVarRows(rows: EnrichedReportRow[]): MoneyVarRow[] {
  const out: MoneyVarRow[] = [];
  for (const r of rows) {
    // Ngoài/trong DM do trang lọc trước; ở đây lấy mọi dòng đã kiểm đang lệch
    if (!r.daKiem) continue;
    if (r.trangThai !== 'Dư hàng' && r.trangThai !== 'Thiếu hàng') continue;
    const sl = r.chenhLech ?? 0;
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
      trangThai: r.trangThai,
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
