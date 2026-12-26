// Client-side parser for Purchase History Excel/CSV reports.
// Supports BOTH:
// 1. Flat customer/product tables (one row per purchase line)
// 2. Grouped ERP/Tally Partywise/Itemwise reports (party header alone in Column A,
//    followed by item rows, skipping Total / Sub Total / Grand Total rows).
// Also converts dates to ISO YYYY-MM-DD and prioritizes regular invoices over Credit Notes (CN/...).

import * as XLSX from "xlsx";
import { normalizeGst, parseNumeric } from "./numbers.js";

const TOTAL_ROW_RE =
  /^(?:grand\s*total|sub\s*total|subtotal|total|opening\s*balance|closing\s*balance|carried\s*forward|brought\s*forward|c\/f|b\/f|round\s*off|net\s*total|page\s*total)\b/i;

const CREDIT_NOTE_RE = /\b(?:cn\s*[/\-]\s*\d+|credit\s*note|cr\.?\s*note|sales\s*return)\b/i;

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function normHeader(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9. ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasHeaderWord(t, kw) {
  const k = normHeader(kw);
  if (!k) return false;
  if (t === k) return true;
  const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${esc}(?:$|[^a-z0-9])`).test(t);
}

const PH_KEYWORDS = {
  customer: [
    "customer", "customer name", "party", "party name", "buyer", "buyer name",
    "client", "client name", "ledger", "ledger name", "account", "account name",
    "company", "company name",
  ],
  product: [
    "product", "product name", "item", "item name", "particulars", "particular",
    "material", "description", "stock item", "goods", "item description",
  ],
  rate: [
    "rate", "unit rate", "unit price", "basic rate", "sale rate", "selling rate",
    "price", "net rate", "avg rate", "last rate", "billed rate",
  ],
  billDate: [
    "bill date", "inv date", "invoice date", "voucher date", "vch date", "date",
    "doc date", "sales date",
  ],
  voucher: [
    "voucher", "voucher no", "vch no", "vch type", "voucher type", "inv no",
    "invoice no", "bill no", "doc type", "type", "ref no", "invoice",
  ],
  ri: ["r/i", "r i", "i/r", "i r", "ri", "ir"],
  uom: ["uom", "unit", "units", "per"],
  gst: ["gst", "gst%", "gst rate", "tax", "tax%", "tax rate", "igst"],
  address: ["address", "billing address", "party address"],
  contactName: ["contact person", "contact name", "attn", "attention"],
  mobile: ["mobile", "mobile no", "phone", "phone no", "contact no", "tel"],
  email: ["email", "e-mail", "email id", "mail"],
  gstin: ["gstin", "gst no", "gst number", "gstin uin"],
};

function pad2(n) {
  return String(n).padStart(2, "0");
}

function makeIso(y, m, d) {
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Parses Excel serial dates, JS Date objects, DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD,
 * and DD-MMM-YY(YY) into ISO "YYYY-MM-DD".
 */
export function parseBillDateToIso(raw) {
  if (raw === null || raw === undefined || raw === "") return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return makeIso(raw.getFullYear(), raw.getMonth() + 1, raw.getDate());
  }

  if (typeof raw === "number" && raw > 20000 && raw < 80000) {
    // Excel serial date (handles 1900 leap-year bug)
    const utcDays = Math.floor(raw - 25569);
    const dt = new Date(utcDays * 86400 * 1000);
    return makeIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  const s = String(raw).trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/);
  if (m) return makeIso(m[1], m[2], m[3]);

  // DD/MM/YYYY or DD-MM-YYYY (Indian default order)
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
  if (m) {
    let year = Number(m[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    return makeIso(year, m[2], m[1]);
  }

  // DD-MMM-YYYY or DD MMM YY (e.g. 14-Nov-25)
  m = s.match(/^(\d{1,2})[\s\-\/.]([a-zA-Z]{3,9})[\s\-\/.](\d{2,4})\b/);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon) {
      let year = Number(m[3]);
      if (year < 100) year += year >= 70 ? 1900 : 2000;
      return makeIso(year, mon, m[1]);
    }
  }

  return null;
}

function detectPurchaseHeader(aoa) {
  let best = { row: 0, score: 0, map: {} };
  const limit = Math.min(25, aoa.length);

  for (let r = 0; r < limit; r++) {
    const row = aoa[r] || [];
    const map = {};
    let score = 0;

    for (let c = 0; c < row.length; c++) {
      const t = normHeader(row[c]);
      if (!t) continue;
      for (const field of [
        "gstin",
        "billDate",
        "ri",
        "voucher",
        "customer",
        "product",
        "rate",
        "uom",
        "gst",
        "address",
        "contactName",
        "mobile",
        "email",
      ]) {
        if (map[field] != null) continue;
        // Prevent "unit rate" / "unit price" from being read as uom.
        if (field === "uom" && /(price|rate|cost|amount|value|total)/.test(t)) continue;
        // Prevent "gst rate" / "tax rate" from being read as unit rate.
        if (field === "rate" && /(gst|tax|igst|cgst|sgst)/.test(t)) continue;
        // Prevent "gstin" from being read as gst%.
        if (field === "gst" && /gstin|number|no\b/.test(t)) continue;
        if (PH_KEYWORDS[field].some((k) => hasHeaderWord(t, k))) {
          map[field] = c;
          score++;
          break;
        }
      }
    }

    // Strongly reward headers that contain product + rate or customer + product.
    if (map.product != null) score += 1.5;
    if (map.rate != null) score += 1.5;
    if (map.customer != null) score += 1.0;

    if (score > best.score) {
      best = { row: r, score, map };
    }
  }

  return best;
}

function isTotalOrNoiseRow(text) {
  const s = String(text ?? "").trim();
  if (!s) return true;
  if (TOTAL_ROW_RE.test(s)) return true;
  if (/^[-=*_\s]+$/.test(s)) return true;
  return false;
}

function rowLooksCreditNote(row, voucherCol) {
  if (voucherCol != null && CREDIT_NOTE_RE.test(String(row[voucherCol] ?? ""))) {
    return true;
  }
  return row.some((cell) => /^cn\s*[/\-]\s*\d+/i.test(String(cell ?? "").trim()));
}

function parseRiValue(raw) {
  const s = String(raw ?? "").trim().toUpperCase();
  if (s === "I" || s === "ISSUE" || s === "ISSUED" || s === "SALE" || s === "SALES") return "I";
  if (s === "R" || s === "RECEIPT" || s === "RECEIVED" || s === "PURCHASE") return "R";
  return "";
}

function isCashSalesName(name) {
  return /^cash\s*sales?$/i.test(String(name ?? "").trim());
}

function shouldPreferRow(existing, incoming) {
  if (!existing) return true;
  // Sales invoices (I) strictly take priority over Receipts/Purchases (R).
  if (existing.riType === "R" && incoming.riType === "I") return true;
  if (existing.riType === "I" && incoming.riType === "R") return false;
  // Regular invoices always take priority over Credit Notes.
  if (existing.isCreditNote && !incoming.isCreditNote) return true;
  if (!existing.isCreditNote && incoming.isCreditNote) return false;
  // Dated beats undated; newer beats older.
  if (incoming.billDate && !existing.billDate) return true;
  if (!incoming.billDate && existing.billDate) return false;
  if (incoming.billDate && existing.billDate) {
    if (incoming.billDate > existing.billDate) return true;
    if (incoming.billDate < existing.billDate) return false;
  }
  if (incoming.rate != null && existing.rate == null) return true;
  return incoming.rate != null;
}

/**
 * Checks whether a row in a grouped Tally/ERP report is a Party header row:
 * non-empty text in Column A, and all remaining columns empty (or just blank spaces).
 */
function isPartyHeaderRow(row, colAIdx = 0) {
  const colA = String(row[colAIdx] ?? "").trim();
  if (!colA || isTotalOrNoiseRow(colA)) return false;
  if (/^\d+(?:[.,]\d+)?$/.test(colA)) return false;
  if (parseBillDateToIso(colA)) return false;

  const rest = row.slice(colAIdx + 1);
  const nonEmptyRest = rest.filter((c) => String(c ?? "").trim() !== "");
  return nonEmptyRest.length === 0;
}

function cleanCustomerHeader(text) {
  return String(text ?? "")
    .replace(/^\s*(?:party|customer|client|ledger)\s*[:\-]\s*/i, "")
    .replace(/\s+/g, " ")
    .replace(/[,;]+$/g, "")
    .replace(/\.{2,}$/g, "")
    .replace(/[,;\s]+$/g, "")
    .trim();
}

function extractFallbackRateFromRow(row, productIdx) {
  for (let c = row.length - 1; c > productIdx; c--) {
    const n = parseNumeric(row[c]);
    if (n !== null && n > 0) return n;
  }
  return null;
}

/**
 * Parses an uploaded Excel/CSV Purchase History ArrayBuffer.
 * mode: "auto" | "flat" | "grouped"
 * options:
 *   - salesOnly (default true): when an R/I column exists, keep "I" (Sales Invoice) rows only
 *     and skip "R" (Receipt / Supplier Purchase / Credit Note) rows.
 *   - skipCashSales (default true): skip walk-in "Cash Sales" entries.
 */
export function parsePurchaseHistoryFile(arrayBuffer, mode = "auto", options = {}) {
  const { salesOnly = true, skipCashSales = true } = options;
  const wb = XLSX.read(new Uint8Array(arrayBuffer), { type: "array", cellDates: false });
  if (!wb.SheetNames.length) {
    throw new Error("This file has no worksheets.");
  }

  const allRawRows = [];
  let detectedMode = "flat";
  let hasRIColumn = false;
  let skippedTotals = 0;
  let skippedReceiptRows = 0;
  let skippedCreditNoteRows = 0;
  let skippedCashSalesRows = 0;
  let creditNoteCount = 0;
  const sheetSummaries = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
    if (!aoa || aoa.length === 0) continue;

    const header = detectPurchaseHeader(aoa);
    const map = header.map;
    const headerRow = header.row;

    // Decide whether this sheet is grouped ERP/Tally Partywise/Itemwise or flat.
    let sheetMode = mode;
    if (sheetMode === "auto") {
      let partyHeaderCount = 0;
      const sampleEnd = Math.min(aoa.length, headerRow + 60);
      for (let r = headerRow + 1; r < sampleEnd; r++) {
        if (isPartyHeaderRow(aoa[r] || [], 0)) partyHeaderCount++;
      }
      if (map.customer == null && partyHeaderCount >= 1) {
        sheetMode = "grouped";
      } else if (map.customer != null) {
        let blankCustomerRows = 0;
        let filledCustomerRows = 0;
        for (let r = headerRow + 1; r < sampleEnd; r++) {
          const row = aoa[r] || [];
          const prod = map.product != null ? String(row[map.product] ?? "").trim() : "";
          const cust = String(row[map.customer] ?? "").trim();
          if (prod) {
            if (cust) filledCustomerRows++;
            else blankCustomerRows++;
          }
        }
        sheetMode =
          partyHeaderCount >= 2 || (blankCustomerRows > filledCustomerRows && partyHeaderCount >= 1)
            ? "grouped"
            : "flat";
      } else {
        sheetMode = partyHeaderCount >= 1 ? "grouped" : "flat";
      }
    }

    if (sheetMode === "grouped") detectedMode = "grouped";

    const productCol = map.product != null ? map.product : sheetMode === "grouped" ? 0 : 1;
    const customerCol = map.customer != null ? map.customer : 0;
    const rateCol = map.rate;
    const dateCol = map.billDate;
    const voucherCol = map.voucher;
    const riCol = map.ri;
    const uomCol = map.uom;
    const gstCol = map.gst;
    if (riCol != null) hasRIColumn = true;

    let currentParty = "";
    let countForSheet = 0;

    for (let r = headerRow + 1; r < aoa.length; r++) {
      const row = aoa[r] || [];
      const firstCell = String(row[0] ?? "").trim();
      const nonEmpty = row.some((c) => String(c ?? "").trim() !== "");
      if (!nonEmpty) continue;

      // Only treat Column A as a total/noise row when Column A is actually populated.
      // Blank Column A rows can be either Col D "Total" rows or valid items missing a Bill No.
      if (firstCell !== "" && isTotalOrNoiseRow(firstCell)) {
        if (TOTAL_ROW_RE.test(firstCell)) skippedTotals++;
        continue;
      }

      if (sheetMode === "grouped" && isPartyHeaderRow(row, 0)) {
        currentParty = cleanCustomerHeader(firstCell);
        continue;
      }

      const rawCustomer = cleanCustomerHeader(
        sheetMode === "grouped"
          ? currentParty || (map.customer != null ? String(row[map.customer] ?? "").trim() : "")
          : String(row[customerCol] ?? "").trim()
      );

      const rawProduct = String(row[productCol] ?? "").trim();

      if (isTotalOrNoiseRow(rawProduct) || isTotalOrNoiseRow(rawCustomer)) {
        if (TOTAL_ROW_RE.test(rawProduct) || TOTAL_ROW_RE.test(rawCustomer)) {
          skippedTotals++;
        }
        continue;
      }

      // Skip repeated header rows embedded inside multi-page Tally exports.
      const prodNorm = normHeader(rawProduct);
      if (prodNorm === "particulars" || prodNorm === "item name" || prodNorm === "product name") {
        continue;
      }

      // Ignore stray party name repeated as its own product row.
      if (sheetMode === "grouped" && rawCustomer && rawProduct.toLowerCase() === rawCustomer.toLowerCase()) {
        continue;
      }

      const riType = riCol != null ? parseRiValue(row[riCol]) : "";
      const isCreditNote = rowLooksCreditNote(row, voucherCol);
      if (isCreditNote) creditNoteCount++;

      // Skip Receipt / Supplier Purchase / CN return rows when salesOnly is enabled.
      if (riCol != null && salesOnly && riType === "R") {
        skippedReceiptRows++;
        if (isCreditNote) skippedCreditNoteRows++;
        continue;
      }

      // Skip walk-in "Cash Sales" entries when skipCashSales is enabled.
      if (skipCashSales && isCashSalesName(rawCustomer)) {
        skippedCashSalesRows++;
        continue;
      }

      const rateVal =
        rateCol != null ? parseNumeric(row[rateCol]) : extractFallbackRateFromRow(row, productCol);
      const billDate = dateCol != null ? parseBillDateToIso(row[dateCol]) : null;

      const gstVal = gstCol != null ? normalizeGst(row[gstCol]) : null;
      const uomVal = uomCol != null ? String(row[uomCol] ?? "").trim() : "";

      allRawRows.push({
        customerName: rawCustomer,
        address: map.address != null ? String(row[map.address] ?? "").trim() : "",
        contactName: map.contactName != null ? String(row[map.contactName] ?? "").trim() : "",
        mobile: map.mobile != null ? String(row[map.mobile] ?? "").trim() : "",
        email: map.email != null ? String(row[map.email] ?? "").trim() : "",
        gstin: map.gstin != null ? String(row[map.gstin] ?? "").trim() : "",
        productName: rawProduct,
        rate: rateVal != null && rateVal >= 0 ? Math.round(rateVal * 100) / 100 : null,
        billDate,
        uom: uomVal,
        gst: gstVal,
        riType,
        isCreditNote,
      });
      countForSheet++;
    }

    sheetSummaries.push({ sheetName, mode: sheetMode, rowCount: countForSheet });
  }

  // Dedupe client-side before upload (regular invoice > Credit Note, newer date > older date, dated > undated).
  const deduped = new Map();
  const customersSet = new Set();

  for (const row of allRawRows) {
    const cNorm = row.customerName.toLowerCase().replace(/\s+/g, " ").trim();
    const pNorm = row.productName.toLowerCase().replace(/\s+/g, " ").trim();
    if (!cNorm || !pNorm) continue;
    customersSet.add(cNorm);
    const key = `${cNorm}\u0000${pNorm}`;
    const existing = deduped.get(key);
    if (shouldPreferRow(existing, row)) {
      deduped.set(key, {
        ...row,
        uom: row.uom || existing?.uom || "",
        gst: row.gst != null ? row.gst : existing?.gst ?? null,
        address: row.address || existing?.address || "",
        contactName: row.contactName || existing?.contactName || "",
        mobile: row.mobile || existing?.mobile || "",
        email: row.email || existing?.email || "",
        gstin: row.gstin || existing?.gstin || "",
      });
    }
  }

  const rows = Array.from(deduped.values());
  return {
    rows,
    detectedMode,
    hasRIColumn,
    rawRowCount: allRawRows.length,
    uniqueCustomerCount: customersSet.size,
    skippedTotals,
    skippedReceiptRows,
    skippedCreditNoteRows,
    skippedCashSalesRows,
    creditNoteCount,
    sheetSummaries,
  };
}
