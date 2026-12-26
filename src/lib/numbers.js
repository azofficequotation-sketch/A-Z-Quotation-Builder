// Shared numeric & GST parsing utilities for A-Z Office Suppliers Quotation Builder.

export const DEFAULT_GST = 18;

/**
 * Parses numbers from messy spreadsheet/invoice strings.
 * Strips commas, ₹, Rs., INR, "/-", and surrounding whitespace.
 * Returns a finite number or null.
 */
export function parseNumeric(raw) {
  if (raw === "" || raw === undefined || raw === null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  let s = String(raw)
    .replace(/₹/g, "")
    .replace(/\b(?:rs\.?|inr)\b/gi, "")
    .replace(/\/-/g, "")
    .replace(/,/g, "")
    .trim();
  if (!s) return null;
  const cleaned = s.replace(/[^0-9.-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "." || cleaned === "-.") return null;
  const m = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = parseFloat(m[0]);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normalizes GST values from fractions (0.18 -> 18), percentages ("18%" -> 18),
 * or bare numbers (18 -> 18). Returns null if blank or invalid.
 */
export function normalizeGst(raw) {
  if (raw === "" || raw === undefined || raw === null) return null;
  const s = typeof raw === "string" ? raw.replace(/%/g, "").trim() : raw;
  const n = parseNumeric(s);
  if (n === null || n < 0) return null;
  if (n > 0 && n <= 1) return Math.round(n * 100 * 100) / 100;
  return Math.round(n * 100) / 100;
}

export function parseRateValue(raw) {
  const n = parseNumeric(raw);
  return n === null ? "" : n;
}

export function formatCurrency(val) {
  if (val === null || val === undefined || val === "" || Number.isNaN(Number(val))) return "—";
  return `₹${Number(val).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
