/**
 * Đề xuất số khu cần kiểm lại (mẫu ngẫu nhiên) theo Cochran + hiệu chỉnh tổng thể hữu hạn (FPC).
 *
 * Mục tiêu: ước lượng tỷ lệ khu lệch với độ tin cậy ~90%, sai số biên ~15%,
 * cân giữa công sức kiểm lại và độ tin cậy hữu ích trên cửa hàng nhỏ–vừa.
 *
 * n0 = Z² × p × (1−p) / E²
 * n  = ceil( n0 / (1 + (n0 − 1) / N) )
 * rồi kẹp min/max: min(N, max(MIN_FLOOR, min(HARD_CAP, n)))
 *
 * Tham số mặc định: Z≈1.645 (90%), p=0.5 (phương sai lớn nhất), E=0.15.
 */

export const RECOUNT_SAMPLE = {
  confidence: 0.9,
  z: 1.645,
  p: 0.5,
  marginError: 0.15,
  /** Không đề xuất dưới 2 khu khi N ≥ 2 */
  minFloor: 2,
  /** Trần cứng để không tốn quá nhiều công sức */
  hardCap: 15,
  /** Ngưỡng % lệch tổng SL khu → coi khu “lệch” khi ước xác suất sai */
  zoneMismatchPct: 5,
} as const;

export type SampleSuggestion = {
  populationN: number;
  proposedN: number;
  confidence: number;
  marginError: number;
  z: number;
  p: number;
  minFloor: number;
  hardCap: number;
  formulaNote: string;
};

export function suggestRecountSampleSize(populationN: number): SampleSuggestion {
  const N = Math.max(0, Math.floor(Number(populationN) || 0));
  const { confidence, z, p, marginError, minFloor, hardCap } = RECOUNT_SAMPLE;

  let proposedN = 0;
  if (N <= 0) {
    proposedN = 0;
  } else if (N === 1) {
    proposedN = 1;
  } else {
    const n0 = (z * z * p * (1 - p)) / (marginError * marginError);
    const nFpc = n0 / (1 + (n0 - 1) / N);
    const raw = Math.ceil(nFpc);
    proposedN = Math.min(N, Math.max(minFloor, Math.min(hardCap, raw)));
  }

  const formulaNote =
    `Cochran + FPC: n₀=Z²p(1−p)/E², n=n₀/(1+(n₀−1)/N); ` +
    `Z=${z} (~${Math.round(confidence * 100)}%), p=${p}, E=${marginError}; ` +
    `kẹp [${minFloor}…${hardCap}] và ≤ N. ` +
    `N=${N} → đề xuất ${proposedN} khu.`;

  return {
    populationN: N,
    proposedN,
    confidence,
    marginError,
    z,
    p,
    minFloor,
    hardCap,
    formulaNote,
  };
}

/** Chọn ngẫu nhiên `k` phần tử không trùng từ mảng (Fisher–Yates một phần). */
export function pickRandomSample<T>(items: T[], k: number): T[] {
  const n = items.length;
  const take = Math.max(0, Math.min(k, n));
  if (take === 0) return [];
  const copy = items.slice();
  for (let i = 0; i < take; i++) {
    const j = i + Math.floor(Math.random() * (n - i));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, take);
}
