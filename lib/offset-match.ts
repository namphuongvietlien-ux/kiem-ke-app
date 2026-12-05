import { nameSimilarity, type EnrichedReportRow } from '@/lib/report-enrich';

export type OffsetPair = {
  id: string;
  surplus: EnrichedReportRow;
  shortage: EnrichedReportRow;
  /** 0..1 — càng cao càng nghi bán nhầm / cấn trừ được */
  score: number;
  nameSim: number;
  sameNhom: boolean;
  qtyGap: number;
  valueGap: number | null;
  /** SL có thể cấn trừ (min abs diff) */
  offsetQty: number;
  /** Giá trị có thể cấn trừ nếu có đủ giá */
  offsetValue: number | null;
  reasons: string[];
};

const absDiff = (r: EnrichedReportRow) => Math.abs(r.chenhLech || 0);

/**
 * Ghép Dư ↔ Thiếu: ưu tiên cùng nhóm, tên giống, SL/giá trị gần nhau.
 * Greedy 1-1 theo score giảm dần.
 */
export function findOffsetPairs(
  rows: EnrichedReportRow[],
  opts: { minScore?: number; minAbsDiff?: number; maxPairs?: number } = {}
): OffsetPair[] {
  const minScore = opts.minScore ?? 0.35;
  const minAbsDiff = opts.minAbsDiff ?? 0.5;
  const maxPairs = opts.maxPairs ?? 200;

  // Ngoài/trong DM do trang lọc trước khi gọi
  const surplus = rows.filter((r) => r.trangThai === 'Dư hàng' && absDiff(r) >= minAbsDiff);
  const shortage = rows.filter((r) => r.trangThai === 'Thiếu hàng' && absDiff(r) >= minAbsDiff);

  type Cand = OffsetPair;
  const cands: Cand[] = [];

  for (const s of surplus) {
    for (const t of shortage) {
      if (s.maHang === t.maHang) continue;
      const nameSim = nameSimilarity(s.tenHang, t.tenHang);
      const sameNhom = Boolean(s.nhom && t.nhom && s.nhom === t.nhom && s.nhom !== 'Chưa phân nhóm');
      const qs = absDiff(s);
      const qt = absDiff(t);
      const offsetQty = Math.min(qs, qt);
      const qtyGap = Math.abs(qs - qt);
      const qtyClose = offsetQty > 0 ? 1 - Math.min(1, qtyGap / Math.max(qs, qt, 1)) : 0;

      let valueGap: number | null = null;
      let valueClose = 0;
      let offsetValue: number | null = null;
      if (s.giaVon != null && t.giaVon != null) {
        const vs = qs * s.giaVon;
        const vt = qt * t.giaVon;
        valueGap = Math.abs(vs - vt);
        offsetValue = Math.min(vs, vt);
        valueClose = offsetValue > 0 ? 1 - Math.min(1, valueGap / Math.max(vs, vt, 1)) : 0;
      }

      const reasons: string[] = [];
      if (nameSim >= 0.35) reasons.push(`Tên giống ${(nameSim * 100).toFixed(0)}%`);
      if (sameNhom) reasons.push(`Cùng nhóm «${s.nhom}»`);
      if (qtyClose >= 0.7) reasons.push(`SL lệch gần nhau (±${qtyGap.toFixed(1)})`);
      if (valueClose >= 0.7 && offsetValue != null) {
        reasons.push(`Giá trị gần nhau (~${Math.round(offsetValue).toLocaleString('vi-VN')}đ)`);
      }
      if (qs >= 1 && qt >= 1 && Math.min(qs, qt) / Math.max(qs, qt) >= 0.9 && nameSim < 0.2) {
        // SL gần bằng nhưng tên khác — vẫn có thể bán nhầm mã khác hẳn
        reasons.push('SL dư ≈ SL thiếu');
      }

      // Trọng số: tên + nhóm + (giá nếu có, không thì SL)
      const hasPrice = s.giaVon != null && t.giaVon != null;
      const score =
        nameSim * 0.4 +
        (sameNhom ? 0.2 : 0) +
        (hasPrice ? valueClose * 0.35 : qtyClose * 0.35) +
        (hasPrice ? qtyClose * 0.05 : 0);

      if (score < minScore && nameSim < 0.45 && !sameNhom) continue;
      if (score < minScore) continue;

      cands.push({
        id: `${s.maHang}__${t.maHang}`,
        surplus: s,
        shortage: t,
        score,
        nameSim,
        sameNhom,
        qtyGap,
        valueGap,
        offsetQty,
        offsetValue,
        reasons: reasons.length ? reasons : ['Khớp yếu — cần rà tay'],
      });
    }
  }

  cands.sort((a, b) => b.score - a.score);

  const usedS = new Set<string>();
  const usedT = new Set<string>();
  const pairs: OffsetPair[] = [];
  for (const c of cands) {
    if (usedS.has(c.surplus.maHang) || usedT.has(c.shortage.maHang)) continue;
    usedS.add(c.surplus.maHang);
    usedT.add(c.shortage.maHang);
    pairs.push(c);
    if (pairs.length >= maxPairs) break;
  }
  return pairs;
}
