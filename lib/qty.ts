// Google Sheets often returns formatted quantities such as "2,797".
// A comma followed by exactly 3 digits is a thousands separator, not a decimal mark.
export function parseQty(val: unknown): number {
  if (val === "" || val === null || val === undefined) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;

  const str = String(val).trim().replace(/\s/g, "");
  if (!str) return 0;

  const normalized =
    str.includes(",") && /,\d{3}(?:$|\.)/.test(str)
      ? str.replace(/,/g, "")
      : str.replace(",", ".");
  const num = parseFloat(normalized);
  return Number.isNaN(num) ? 0 : num;
}
