import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ExportReportRow } from '@/lib/export-report';
import type { AdjustRow } from '@/lib/misa-kiem-ke';

/**
 * Ứng viên bán dư: đã kiểm và thực tế (A) > tồn sổ đợt (B).
 * Gồm cả mã còn tồn sổ > 0 — bán hết tồn cũ rồi bán tiếp phần dư (không còn tồn sổ).
 */
export function isSurplusForSale(
  r: Pick<ExportReportRow, 'trangThai' | 'slHeThong' | 'slThucTe' | 'daKiem' | 'chenhLech'>
): boolean {
  if (!r.daKiem) return false;
  const a = Number(r.slThucTe);
  const b = Number(r.slHeThong) || 0;
  if (Number.isFinite(a) && a - b > 0.001) return true;
  const chenh = Number(r.chenhLech);
  if (Number.isFinite(chenh) && chenh > 0.001) return true;
  return r.trangThai === 'Dư hàng';
}

/** @deprecated Dùng isSurplusForSale — giữ alias để smoke/import cũ không gãy. */
export const isDuHangThieuTon = isSurplusForSale;

export type SurplusSaleLine = {
  maHang: string;
  tenHang: string;
  dvt: string;
  slHeThong: number;
  slThucTe: number;
  chenhLech: number;
  /** SL bán: 0 khi chưa chọn; khi tick mặc định = chênh dư A−B */
  qtyBan: number;
  selected: boolean;
  note: string;
  ngoaiDanhMuc?: boolean;
  /** true khi tồn sổ ≈ 0 (thiếu tồn) — vẫn cùng danh sách A>B */
  thieuTon?: boolean;
};

export function buildSurplusSaleCandidates(rows: EnrichedReportRow[]): SurplusSaleLine[] {
  return rows
    .filter(isSurplusForSale)
    .map((r) => {
      const a = Number(r.slThucTe) || 0;
      const b = Number(r.slHeThong) || 0;
      const chenh = Number.isFinite(Number(r.chenhLech)) ? Number(r.chenhLech) : a - b;
      return {
        maHang: r.maHang,
        tenHang: r.tenHang,
        dvt: r.dvt || '-',
        slHeThong: b,
        slThucTe: a,
        chenhLech: chenh,
        // Chỉ điền SL bán khi user chọn / đã lưu — không tự điền = toàn bộ dư
        qtyBan: 0,
        selected: false,
        note: '',
        ngoaiDanhMuc: r.ngoaiDanhMuc,
        thieuTon: b <= 0.001,
      };
    })
    .sort((a, b) => b.chenhLech - a.chenhLech || a.maHang.localeCompare(b.maHang, 'vi'));
}

export type SurplusSaleWorkspacePayload = {
  lines: {
    maHang: string;
    qtyBan: number;
    selected: boolean;
    note?: string;
  }[];
  savedAt?: string;
};

/** Ghép lựa chọn đã lưu vào danh sách ứng viên. Chỉ hiện SL bán khi đã chọn/lưu bán. */
export function mergeSurplusSaleWorkspace(
  candidates: SurplusSaleLine[],
  payload: SurplusSaleWorkspacePayload | null | undefined
): SurplusSaleLine[] {
  if (!payload?.lines?.length) return candidates;
  const byMa = new Map(payload.lines.map((l) => [l.maHang.trim(), l]));
  return candidates.map((c) => {
    const saved = byMa.get(c.maHang.trim());
    if (!saved) return { ...c, selected: false, qtyBan: 0 };
    const selected = Boolean(saved.selected);
    const qty = Number(saved.qtyBan);
    return {
      ...c,
      selected,
      // Unsold: luôn trống/0 — không giữ số dư cũ từ lần lưu trước
      qtyBan: selected && Number.isFinite(qty) && qty > 0 ? qty : 0,
      note: typeof saved.note === 'string' ? saved.note : c.note,
    };
  });
}

/** Khi tick chọn bán: mặc định SL bán = dư nếu chưa nhập. */
export function qtyBanOnSelect(chenhLech: number, currentQtyBan: number): number {
  const cur = Number(currentQtyBan);
  if (Number.isFinite(cur) && cur > 0) return cur;
  const chenh = Number(chenhLech);
  return Number.isFinite(chenh) && chenh > 0 ? chenh : 0;
}

/** Map mã → SL bán từ workspace (chỉ dòng selected > 0). */
export function selectedBanDuMap(
  sales: { maHang: string; qtyBan: number; selected?: boolean }[] | SurplusSaleWorkspacePayload | null | undefined
): Map<string, number> {
  const map = new Map<string, number>();
  const lines = Array.isArray(sales)
    ? sales
    : sales && typeof sales === 'object' && Array.isArray((sales as SurplusSaleWorkspacePayload).lines)
      ? (sales as SurplusSaleWorkspacePayload).lines
      : [];
  for (const s of lines) {
    if (s.selected === false) continue;
    const ma = String(s.maHang || '').trim();
    const q = Number(s.qtyBan);
    if (!ma || !Number.isFinite(q) || q <= 0) continue;
    map.set(ma, (map.get(ma) || 0) + q);
  }
  return map;
}

function statusAfterDiff(
  r: Pick<ExportReportRow, 'ngoaiDanhMuc' | 'daKiem'>,
  chenh: number
): string {
  if (r.ngoaiDanhMuc) return 'Ngoài danh mục';
  if (!r.daKiem) return 'Chưa kiểm';
  if (chenh > 0.001) return 'Dư hàng';
  if (chenh < -0.001) return 'Thiếu hàng';
  return 'Khớp';
}

/**
 * Áp SL bán dư vào dòng báo cáo kiểm kê (export / phân tích / K9 / cấn trừ…).
 * Giảm `slThucTe` theo SL bán → chênh lệch và trạng thái tính lại. Không đụng DB counts.
 */
export function applySurplusSalesToReportRows(
  rows: ExportReportRow[],
  sales: { maHang: string; qtyBan: number; selected?: boolean }[] | SurplusSaleWorkspacePayload | null | undefined,
  opts?: { absRecount?: number; pctRecount?: number }
): { rows: ExportReportRow[]; applied: number; totalQty: number } {
  const map = selectedBanDuMap(sales);
  if (map.size === 0) return { rows, applied: 0, totalQty: 0 };

  const abs = opts?.absRecount ?? 10;
  const pct = opts?.pctRecount ?? 0.2;
  let applied = 0;
  let totalQty = 0;

  const next = rows.map((r) => {
    const sell = map.get(r.maHang.trim()) || 0;
    if (sell <= 0 || !r.daKiem || r.slThucTe == null || !Number.isFinite(r.slThucTe)) return r;
    const a0 = Number(r.slThucTe);
    const b = Number(r.slHeThong) || 0;
    const a1 = a0 - sell;
    const chenh = a1 - b;
    const noteExtra = `Đã bán dư ${sell}`;
    const ghiChu = r.ghiChu ? `${r.ghiChu}; ${noteExtra}` : noteExtra;
    const canDemLai =
      !r.ngoaiDanhMuc &&
      (Math.abs(chenh) >= abs || (b > 0.001 && Math.abs(chenh) >= pct * b));
    applied++;
    totalQty += sell;
    return {
      ...r,
      slThucTe: a1,
      chenhLech: chenh,
      trangThai: statusAfterDiff(r, chenh),
      ghiChu,
      canDemLai,
      chenhLechSoVoiChot:
        r.tonLucChot != null && Number.isFinite(r.tonLucChot) ? a1 - Number(r.tonLucChot) : r.chenhLechSoVoiChot,
    };
  });
  return { rows: next, applied, totalQty };
}

/**
 * Áp SL đã chọn bán vào dòng MISA: giảm chênh lệch kiểm kê / SL xuất tương ứng.
 * Không xóa mã khỏi danh sách — chỉ giảm phần đã bán (phần dư A−B).
 */
export function applySurplusSalesToAdjustRows(
  rows: AdjustRow[],
  sales: { maHang: string; qtyBan: number; selected?: boolean }[]
): { rows: AdjustRow[]; applied: number; totalQty: number } {
  const map = new Map<string, number>();
  for (const s of sales) {
    if (s.selected === false) continue;
    const ma = String(s.maHang || '').trim();
    const q = Number(s.qtyBan);
    if (!ma || !Number.isFinite(q) || q <= 0) continue;
    map.set(ma, (map.get(ma) || 0) + q);
  }
  let applied = 0;
  let totalQty = 0;
  const next = rows.map((r) => {
    const sell = map.get(r.maHang.trim()) || 0;
    if (sell <= 0) return r;
    const chenh =
      r.chenhLechKiemKe != null && Number.isFinite(r.chenhLechKiemKe)
        ? Number(r.chenhLechKiemKe)
        : (Number(r.slThucTe) || 0) - (Number(r.slHeThong) || 0);
    const newChenh = chenh - sell;
    applied++;
    totalQty += sell;
    const tonNow = r.tonHienTai != null && Number.isFinite(r.tonHienTai) ? Number(r.tonHienTai) : null;
    return {
      ...r,
      chenhLechKiemKe: newChenh,
      slThucTe: tonNow != null ? tonNow + newChenh : (Number(r.slThucTe) || 0) - sell,
      nguon: r.nguon ? `${r.nguon}+ban_du` : 'ban_du',
    };
  });
  return { rows: next, applied, totalQty };
}
