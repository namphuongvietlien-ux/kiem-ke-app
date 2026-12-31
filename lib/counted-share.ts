/** Percent of session SKUs already counted: counted ÷ (counted + uncounted). */
export function countedSharePercent(countedSku: number, uncountedSku: number): number | null {
  const total = countedSku + uncountedSku;
  if (!Number.isFinite(countedSku) || !Number.isFinite(uncountedSku) || total <= 0) return null;
  return Math.min(100, Math.round((countedSku / total) * 100));
}
