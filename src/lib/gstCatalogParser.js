// Client-side parser for Stock Item GST% Excel/CSV master reports.
// Handles reports like:
//   Row N:   GST % | Product    (or Product | GST %)
//   Rows...: 5.0000 | Item A
//            (blank)| Exempt Item  -> treated as 0% GST
//
// Cleaning defaults:
// - Skips blank names, total/grand-total/sub-total rows, and junk header repeats ("Product Name").
// - Skips "NOT IN USE" / "NOT USE" / "DNU" items (toggleable).
// - Skips "OB " prefixed items (toggleable).
// - Treats blank GST% cells as 0% exempt.
// - On duplicate normalized product names with conflicting GST%, keeps the higher GST%.

import * as XLSX from "xlsx";
import { normalizeGst } from "./numbers.js";

const TOTAL_ROW_RE =
  /^(?:grand\s*total|sub\s*total|subtotal|total|net\s*total|page\s*total|round\s*off)\b/i;

const JUNK_NAMES = new Set([
  "product",
  "product name",
  "item",
  "item name",
  "particulars",
  "particular",
  "description",
  "stock item",
  "material",
]);

const NOT_IN_USE_RE =
  /\b(?:not\s*in\s*use|not\s*use|note?\s*in\s*use?|not\s*in\s*ush?|no\s*in\s*use|dnu)\b/i;

const OB_PREFIX_RE = /^ob\s+/i;

const GST_HEADER_WORDS = ["gst %", "gst%", "gst", "gst rate", "tax %", "tax%", "tax", "tax rate", "igst"];
const PRODUCT_HEADER_WORDS = [
  "product name",
  "product",
  "item name",
  "item",
  "stock item",
  "particulars",
  "particular",
  "description",
  "material",
];

function normHeader(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9% ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normKey(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function detectGstHeader(aoa) {
  let best = { row: 0, gstCol: 0, productCol: 1, score: 0 };
  const limit = Math.min(25, aoa.length);

  for (let r = 0; r < limit; r++) {
    const row = aoa[r] || [];
    let gstCol = null;
    let productCol = null;
    let score = 0;

    for (let c = 0; c < row.length; c++) {
      const t = normHeader(row[c]);
      if (!t) continue;
      if (gstCol === null && GST_HEADER_WORDS.some((k) => t === k || t.includes("gst") || t.includes("tax"))) {
        if (!/gstin/.test(t)) {
          gstCol = c;
          score += 2;
          continue;
        }
      }
      if (
        productCol === null &&
        PRODUCT_HEADER_WORDS.some((k) => t === k || t.includes(k))
      ) {
        productCol = c;
        score += 2;
      }
    }

    if (gstCol !== null && productCol !== null && score > best.score) {
      best = { row: r, gstCol, productCol, score };
    }
  }

  return best;
}

/**
 * Parses a Stock Item GST% Excel/CSV ArrayBuffer.
 * options:
 *   - skipNotInUse (default true)
 *   - skipObPrefix (default true)
 *   - keepHigherOnConflict (default true)
 */
export function parseGstCatalogFile(arrayBuffer, options = {}) {
  const {
    skipNotInUse = true,
    skipObPrefix = true,
    keepHigherOnConflict = true,
  } = options;

  const wb = XLSX.read(new Uint8Array(arrayBuffer), { type: "array", cellDates: false });
  if (!wb.SheetNames.length) {
    throw new Error("This file has no worksheets.");
  }

  const deduped = new Map();
  let totalRead = 0;
  let skippedNotInUse = 0;
  let skippedObPrefix = 0;
  let skippedJunkOrTotals = 0;
  let skippedInvalidGst = 0;
  let duplicateCount = 0;
  const conflicts = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
    if (!aoa || aoa.length === 0) continue;

    const header = detectGstHeader(aoa);
    const { row: headerRow, gstCol, productCol } = header;

    for (let r = headerRow + 1; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const rawName = String(row[productCol] ?? "").trim();
      const rawGst = row[gstCol];

      // Blank product name (e.g., spacer row or grand-total sum row under GST column)
      if (!rawName) continue;

      const nameNorm = normKey(rawName);
      if (TOTAL_ROW_RE.test(rawName) || JUNK_NAMES.has(nameNorm)) {
        skippedJunkOrTotals++;
        continue;
      }

      totalRead++;

      if (skipNotInUse && NOT_IN_USE_RE.test(rawName)) {
        skippedNotInUse++;
        continue;
      }

      if (skipObPrefix && OB_PREFIX_RE.test(rawName)) {
        skippedObPrefix++;
        continue;
      }

      // Blank GST% cell in Tally/ERP GST reports means 0% exempt.
      let gstRate;
      if (rawGst === "" || rawGst === null || rawGst === undefined) {
        gstRate = 0;
      } else {
        const parsed = normalizeGst(rawGst);
        if (parsed === null || parsed < 0 || parsed > 100) {
          skippedInvalidGst++;
          continue;
        }
        gstRate = parsed;
      }

      const existing = deduped.get(nameNorm);
      if (existing) {
        duplicateCount++;
        if (existing.gstRate !== gstRate) {
          const chosen = keepHigherOnConflict
            ? Math.max(existing.gstRate, gstRate)
            : Math.min(existing.gstRate, gstRate);
          conflicts.push({
            productName: rawName,
            rates: [existing.gstRate, gstRate],
            chosen,
          });
          deduped.set(nameNorm, {
            productName: chosen === gstRate ? rawName : existing.productName,
            gstRate: chosen,
          });
        }
      } else {
        deduped.set(nameNorm, {
          productName: rawName.replace(/\s+/g, " ").trim(),
          gstRate,
        });
      }
    }
  }

  const rows = Array.from(deduped.values());
  const breakdownMap = new Map();
  for (const r of rows) {
    breakdownMap.set(r.gstRate, (breakdownMap.get(r.gstRate) || 0) + 1);
  }
  const breakdown = Array.from(breakdownMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([gstRate, count]) => ({ gstRate, count }));

  return {
    rows,
    totalRead,
    skippedNotInUse,
    skippedObPrefix,
    skippedJunkOrTotals,
    skippedInvalidGst,
    duplicateCount,
    conflictCount: conflicts.length,
    conflicts,
    breakdown,
  };
}
