import type { EnrichedReportRow } from '@/lib/report-enrich';
import type { ExportReportRow } from '@/lib/export-report';
import type { AdjustRow } from '@/lib/misa-kiem-ke';

/** Mã dư hàng + thiếu tồn sổ (tồn đợt ≈ 0) — ứng viên bán để khớp điều chỉnh. */
export function isDuHangThieuTon(r: Pick<ExportReportRow, 'trangThai' | 'slHeThong' | 'daKiem' | 'chenhLech'>): boolean {
  if (!r.daKiem) return false;
  if (r.trangThai !== 'Dư hàng') return false;
  const ton = Number(r.slHeThong) || 0;
  if (ton > 0.001) return false;
  const chenh = Number(r.chenhLech);
  return Number.isFinite(chenh) && chenh > 0.001;
}

export type SurplusSaleLine = {
  maHang: string;
  tenHang: string;
  dvt: string;
  slHeThong: number;
  slThucTe: number;
  chenhLech: number;
  /** SL sẽ bán để khớp (mặc định = chênh dư) */
  qtyBan: number;
  selected: boolean;
  note: string;
  ngoaiDanhMuc?: boolean;
};

export function buildSurplusSaleCandidates(rows: EnrichedReportRow[]): SurplusSaleLine[] {
  return rows
    .filter(isDuHangThieuTon)
    .map((r) => {
      const chenh = Number(r.chenhLech) || 0;
      return {
        maHang: r.maHang,
        tenHang: r.tenHang,
        dvt: r.dvt || '-',
        slHeThong: Number(r.slHeThong) || 0,
        slThucTe: Number(r.slThucTe) || 0,
        chenhLech: chenh,
        qtyBan: chenh,
        selected: false,
        note: '',
        ngoaiDanhMuc: r.ngoaiDanhMuc,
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

/** Ghép lựa chọn đã lưu vào danh sách ứng viên. */
export function mergeSurplusSaleWorkspace(
  candidates: SurplusSaleLine[],
  payload: SurplusSaleWorkspacePayload | null | undefined
): SurplusSaleLine[] {
  if (!payload?.lines?.length) return candidates;
  const byMa = new Map(payload.lines.map((l) => [l.maHang.trim(), l]));
  return candidates.map((c) => {
    const saved = byMa.get(c.maHang.trim());
    if (!saved) return c;
    const qty = Number(saved.qtyBan);
    return {
      ...c,
      selected: Boolean(saved.selected),
      qtyBan: Number.isFinite(qty) && qty >= 0 ? qty : c.qtyBan,
      note: typeof saved.note === 'string' ? saved.note : c.note,
    };
  });
}

/**
 * Áp SL đã chọn bán vào dòng MISA: giảm chênh lệch kiểm kê / SL xuất tương ứng.
 * Không xóa mã khỏi danh sách — chỉ giảm phần đã bán.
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
