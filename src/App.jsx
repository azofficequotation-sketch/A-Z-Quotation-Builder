import React, { useState, useRef, useMemo, useEffect, useCallback } from "react";
import * as XLSX from "xlsx";
import {
  Upload,
  FileSpreadsheet,
  FileText,
  AlertTriangle,
  Check,
  Trash2,
  Plus,
  ArrowRight,
  ArrowLeft,
  Download,
  RotateCcw,
  Sparkles,
  Wand2,
  Database,
  Undo2,
  CheckCircle2,
  Copy,
  Percent,
} from "lucide-react";
import {
  DEFAULT_GST,
  normalizeGst,
  parseNumeric,
  parseRateValue,
  formatCurrency,
} from "./lib/numbers.js";
import {
  autoDetectCustomer,
  extractExcelBillToClues,
} from "./lib/customerMatch.js";
import CustomerPicker from "./components/CustomerPicker.jsx";
import PurchaseHistoryModal from "./components/PurchaseHistoryModal.jsx";

// ---------- palette / tokens ----------
const C = {
  ink: "#1F3A5F",
  inkDark: "#152A45",
  paper: "#F6F3EA",
  paperDark: "#EDE7D6",
  card: "#FFFFFF",
  gold: "#A9741F",
  goldSoft: "#F1E4C6",
  text: "#2B2A28",
  muted: "#6F6C63",
  border: "#DCD5C0",
  danger: "#B23A34",
  dangerSoft: "#F6E2E0",
  good: "#3E6B4F",
  goodSoft: "#E1EBE3",
};

const SERIF = '"Iowan Old Style", "Palatino Linotype", Georgia, "Times New Roman", serif';

// The A-Z Office Suppliers quotation template, embedded as-is (base64). We never
// rebuild the sheet from scratch — we load these exact bytes, edit specific cell
// values in place, and clone rows using the template's own styles when more rows
// are needed. This is what keeps every color, border, font and number format
// identical to the original letterhead. Derived from the company's own reference
// file: 1 pre-styled item row (row 24), grand-total SUM row, a fixed Terms &
// Conditions block, and the Authorised Signatory footer.
const TEMPLATE_B64 =
  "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";

// ---------- column detection on the SOURCE file being imported ----------
const KEYWORDS = {
  slno: ["s.no", "s no", "sno", "sl.no", "sl no", "slno", "s.n", "serial no", "serial number", "sr.no", "sr no"],
  material: [
    "item", "items", "material", "materials", "product", "products",
    "particulars", "particular", "name of item", "item name",
    "goods", "product name", "item name",
  ],
  qty: ["qty", "quantity", "q.ty", "qty."],
  uom: ["uom", "unit", "units", "u.o.m", "measure", "measurement"],
  rate: ["rate", "price", "basic rate", "unit rate", "unit price", "cost per unit", "rate per unit"],
  gst: ["gst", "gst%", "gst %", "gst rate", "tax", "tax%", "tax %", "tax rate", "igst"],
  brand: ["brand", "recommended brand", "preferred brand", "make", "manufacturer"],
  remarks: ["remark", "remarks", "note", "notes", "specification", "spec", "purpose", "usage", "location", "description"],
};

// Generic short keywords (like "unit" or "make") are real header words on their own,
// but as a raw substring they also false-positive inside unrelated multi-word headers
// (e.g. "unit" inside "Unit Price"). If a header contains one of these "disqualifier"
// words, we skip matching it to the paired category even if a keyword also appears —
// the disqualifier wins because it signals the column means something else entirely.
const DISQUALIFIERS = {
  uom: ["price", "rate", "cost", "amount", "value", "mrp", "total"],
};

function norm(s) {
  // Non-alphanumeric separators (/, -, (), etc.) become spaces rather than being
  // deleted, so "Make/Manufacturer" stays two boundary-separated words instead of
  // collapsing into "makemanufacturer" — which would defeat whole-word matching.
  return String(s ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9. ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Whole-word/phrase match instead of raw substring, so "make" matches a header that
// says "Make" or "Make/Brand" but not one that happens to contain "make" mid-word
// (e.g. "Remake", "Handmade").
function hasWord(t, keyword) {
  const k = norm(keyword);
  if (!k) return false;
  if (t === k) return true;
  const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // boundary = start/end of string OR any non-alphanumeric char (space, period, slash…)
  // so "SL NO." still matches keyword "sl no", but "Unit Price" only matches "unit"
  // as its own word, not as a fragment glued to unrelated letters.
  return new RegExp(`(?:^|[^a-z0-9])${esc}(?:$|[^a-z0-9])`).test(t);
}

function matchCategory(cellValue) {
  const t = norm(cellValue);
  if (!t) return null;
  const order = ["slno", "qty", "uom", "rate", "gst", "brand", "material", "remarks"];
  for (const cat of order) {
    const disq = DISQUALIFIERS[cat];
    if (disq && disq.some((d) => hasWord(t, d))) continue;
    if (KEYWORDS[cat].some((k) => hasWord(t, k))) return cat;
  }
  return null;
}

function excelColLetter(idx) {
  let s = "";
  let n = idx + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function detectHeaderRow(aoa) {
  let best = { row: 0, score: 0 };
  const limit = Math.min(20, aoa.length);
  for (let r = 0; r < limit; r++) {
    const row = aoa[r] || [];
    const cats = new Set();
    row.forEach((cell) => {
      const c = matchCategory(cell);
      if (c) cats.add(c);
    });
    if (cats.size > best.score) best = { row: r, score: cats.size };
  }
  return best.score >= 2 ? best.row : 0;
}

function buildColumns(aoa, headerRow) {
  const sample = aoa.slice(0, Math.min(aoa.length, 30));
  const width = Math.max(1, ...sample.map((r) => (r ? r.length : 0)));
  const headerCells = aoa[headerRow] || [];
  const cols = [];
  for (let i = 0; i < width; i++) {
    const raw = headerCells[i];
    const label = raw !== undefined && raw !== "" ? String(raw).trim() : "";
    cols.push({ idx: i, letter: excelColLetter(i), label: label || `(Column ${excelColLetter(i)})` });
  }
  return cols;
}

function autoMap(aoa, headerRow) {
  const map = { slno: null, material: null, qty: null, uom: null, rate: null, gst: null, remarks: null, brand: null };
  const headerCells = aoa[headerRow] || [];
  headerCells.forEach((cell, i) => {
    const cat = matchCategory(cell);
    if (cat && map[cat] == null) map[cat] = i;
  });
  return map;
}

function detectCombined(aoa, headerRow, map) {
  if (map.uom != null || map.qty == null) return false;
  let letters = 0;
  let total = 0;
  for (let r = headerRow + 1; r < Math.min(aoa.length, headerRow + 8); r++) {
    const v = aoa[r] ? aoa[r][map.qty] : undefined;
    if (v === undefined || v === "") continue;
    total++;
    if (typeof v === "string" && /[a-zA-Z]/.test(v)) letters++;
  }
  return total > 0 && letters / total >= 0.5;
}

// Some source files put the unit right in the item name instead of a separate
// column, e.g. "Empty spray bottle-1 L". When the Uom field is otherwise blank,
// pull a trailing "-<number><unit>" off the name and use it as the Uom.
const EMBEDDED_UOM_RE =
  /-\s*(?:\d+(?:\.\d+)?)\s*(l|litre|litres|ltr|ml|kg|kgs|gm|gms|g|mg|cm|mm|m|pcs|pc|box|pack|packet|set|inch|ft|oz|lb|nos)\.?\s*$/i;

function extractEmbeddedUom(material) {
  const m = material.match(EMBEDDED_UOM_RE);
  if (!m) return null;
  const uom = m[1].trim();
  const name = material.slice(0, m.index).trim();
  if (!name) return null;
  return { name, uom };
}

function parseQtyUom(raw) {
  if (raw === "" || raw === undefined || raw === null) return { qty: "", uom: "", flagged: false };
  if (typeof raw === "number") return { qty: raw, uom: "", flagged: false };
  const str = String(raw).trim();
  const m = str.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (m) return { qty: parseFloat(m[1]), uom: m[2].trim(), flagged: false };
  return { qty: "", uom: str, flagged: true };
}

// GST columns in source files show up as a fraction (0.18), a bare number (18) or a
// percent string ("18%"). Delegates to shared normalizeGst helper.
function parseGst(raw) {
  return normalizeGst(raw);
}

// Rate/Price columns in source files sometimes carry a currency symbol or thousands
// separators (e.g. "₹1,250", "Rs. 1250.50", "INR 1,250") — delegates to parseRateValue.
function parseRate(raw) {
  return parseRateValue(raw);
}

function buildItems(aoa, headerRow, map, combined, appendRemarks) {
  const items = [];
  for (let r = headerRow + 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    const materialRaw = map.material != null ? row[map.material] : "";
    const slnoRaw = map.slno != null ? row[map.slno] : "";
    const qtyRaw = map.qty != null ? row[map.qty] : "";
    const uomRawSep = map.uom != null ? row[map.uom] : "";
    const rateRaw = map.rate != null ? row[map.rate] : "";
    const gstRaw = map.gst != null ? row[map.gst] : "";
    const remarksRaw = map.remarks != null ? row[map.remarks] : "";
    const brandRaw = map.brand != null ? row[map.brand] : "";
    const materialStr = String(materialRaw ?? "").trim();
    const hasAnyData =
      materialStr !== "" || String(qtyRaw ?? "").trim() !== "" || String(slnoRaw ?? "").trim() !== "";

    if (!hasAnyData) {
      // Never break early on blank lines — supplier lists often contain spacer rows between sections.
      continue;
    }

    let qty = "";
    let uom = "";
    let flagged = false;
    if (combined) {
      const parsed = parseQtyUom(qtyRaw);
      qty = parsed.qty;
      uom = parsed.uom;
      flagged = parsed.flagged;
    } else {
      const n = parseNumeric(qtyRaw);
      qty = n === null ? "" : n;
      uom = String(uomRawSep ?? "").trim();
    }
    if (qty === "") flagged = true; // no usable quantity (column missing, blank cell, or unparsable) — always surface it

    let material = materialStr;
    if (uom === "") {
      const extracted = extractEmbeddedUom(material);
      if (extracted) {
        material = extracted.name;
        uom = extracted.uom;
      }
    }
    const brandStr = String(brandRaw ?? "").trim();
    if (brandStr !== "" && material !== "") {
      material = `${brandStr}-${material}`;
    }
    if (appendRemarks && remarksRaw && String(remarksRaw).trim() !== "") {
      material = `${material} (${String(remarksRaw).trim()})`;
    }
    if (material === "" && qty === "") continue;
    const parsedGst = parseGst(gstRaw);
    const gst = parsedGst ?? DEFAULT_GST;
    const gstFromSource = parsedGst !== null;
    const rate = parseRate(rateRaw);
    items.push({ material, qty, uom, gst, gstFromSource, rate, flagged });
  }
  return items;
}

function formatDateDMY(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// ---------- ExcelJS is loaded from CDN at generate-time ----------
// The 'xlsx' (SheetJS Community Edition) library used elsewhere in this file cannot
// write cell styles back into a file — it silently drops fonts, fills and colors on
// write, which is why earlier output came out as plain text. ExcelJS preserves the
// template's exact formatting: setting a cell's .value leaves its existing font/fill/
// border untouched, and duplicateRow()/spliceRows() carry row styling along with them.
let excelJsPromise = null;
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if (excelJsPromise) return excelJsPromise;
  excelJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js";
    script.onload = () => {
      if (window.ExcelJS) return resolve(window.ExcelJS);
      excelJsPromise = null;
      reject(new Error("ExcelJS failed to load"));
    };
    script.onerror = () => {
      excelJsPromise = null;
      reject(new Error("ExcelJS failed to load"));
    };
    document.head.appendChild(script);
  });
  return excelJsPromise;
}

// ---------- PDF is loaded via pdf.js from CDN, rendered to page images, then sent
// (via our own /api/extract-pdf serverless function, which holds GEMINI_API_KEY)
// to Gemini (gemini-3.5-flash-lite) to extract line items and buyer "Bill To" details.
let pdfJsPromise = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfJsPromise) return pdfJsPromise;
  pdfJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js";
    script.onload = () => {
      if (!window.pdfjsLib) {
        pdfJsPromise = null;
        return reject(new Error("pdf.js failed to load"));
      }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    script.onerror = () => {
      pdfJsPromise = null;
      reject(new Error("pdf.js failed to load"));
    };
    document.head.appendChild(script);
  });
  return pdfJsPromise;
}

const MAX_PDF_PAGES = 30;

async function pdfToPageImages(arrayBuffer, onProgress) {
  const pdfjsLib = await loadPdfJs();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  // Never drop pages silently — a partial item list is worse than an error.
  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new Error(`this PDF has ${pdf.numPages} pages and the limit is ${MAX_PDF_PAGES}; please split it`);
  }
  const n = pdf.numPages;
  const images = [];
  for (let i = 1; i <= n; i++) {
    if (onProgress) onProgress(i, n);
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    images.push(canvas.toDataURL("image/jpeg", 0.85).split(",")[1]);
  }
  return images;
}

const MAX_IMAGE_DIM = 1600;

// A photographed/scanned item list (.jpg/.png/.webp) is read the same way a
// PDF page is: downscale to a sane max dimension (phone photos can be huge)
// and re-encode as JPEG, so the payload sent to /api/extract-pdf stays small
// and consistent regardless of the source camera's resolution.
// Uses a data: URI (FileReader.readAsDataURL) rather than a blob: URL — some
// sandboxed preview environments block blob: URLs as <img> sources, which
// silently fails every image upload while PDFs (rendered straight to canvas
// by pdf.js, no <img>/blob involved) keep working.
function imageFileToPageImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Couldn't read this image file."));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
          const scale = MAX_IMAGE_DIM / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.85).split(",")[1]);
      };
      img.onerror = () => reject(new Error("Couldn't read this image file."));
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Pages are sent two at a time to /api/extract-pdf (Gemini) with automatic split
// fallback when a reply is truncated by max output tokens.
const PDF_PAGES_PER_REQUEST = 2;

function hasAnyBillTo(b) {
  if (!b || typeof b !== "object") return false;
  return Boolean(b.companyName || b.address || b.contactName || b.mobile || b.email);
}

function mergeBillTo(primary, secondary) {
  if (!hasAnyBillTo(primary)) return hasAnyBillTo(secondary) ? { ...secondary } : null;
  if (!hasAnyBillTo(secondary)) return { ...primary };
  return {
    companyName: primary.companyName || secondary.companyName || "",
    address: primary.address || secondary.address || "",
    contactName: primary.contactName || secondary.contactName || "",
    mobile: primary.mobile || secondary.mobile || "",
    email: primary.email || secondary.email || "",
  };
}

function normalizeAiItems(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .map((entry) => {
      const [desc, qty, uom, rate, gst] = Array.isArray(entry) ? entry : [];
      const material = String(desc ?? "").trim();
      const qtyNum = qty === null || qty === undefined || qty === "" ? null : parseNumeric(qty);
      const rateNum = rate === null || rate === undefined || rate === "" ? "" : parseRateValue(rate);
      const parsedGst = normalizeGst(gst);
      const gstNum = parsedGst ?? DEFAULT_GST;
      const gstFromSource = parsedGst !== null;
      const flagged = qtyNum === null;
      return {
        material,
        qty: flagged ? "" : qtyNum,
        uom: String(uom ?? "").trim(),
        gst: gstNum,
        gstFromSource,
        rate: rateNum,
        flagged,
      };
    })
    .filter((it) => it.material !== "");
}

async function extractItemsFromPdf(images, onProgress) {
  const allItems = [];
  let billTo = null;
  const total = images.length;

  for (let i = 0; i < total; i += PDF_PAGES_PER_REQUEST) {
    const batch = images.slice(i, i + PDF_PAGES_PER_REQUEST);
    const endPage = Math.min(total, i + batch.length);
    if (onProgress) {
      onProgress(
        batch.length === 1
          ? `Reading page ${i + 1} of ${total}…`
          : `Reading pages ${i + 1}–${endPage} of ${total}…`
      );
    }
    const res = await extractItemsFromImageBatch(batch);
    allItems.push(...res.items);
    billTo = mergeBillTo(billTo, res.billTo);
  }
  return { items: allItems, billTo };
}

async function extractItemsFromImageBatch(images) {
  const response = await fetch("/api/extract-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind: "pages",
      images,
      max_tokens: 8192,
    }),
  });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Server returned an unreadable response (status ${response.status}).`);
  }

  if (!response.ok) {
    throw new Error(data?.error?.message || `Request failed (status ${response.status}).`);
  }

  if (data.truncated) {
    if (images.length > 1) {
      const mid = Math.ceil(images.length / 2);
      const left = await extractItemsFromImageBatch(images.slice(0, mid));
      const right = await extractItemsFromImageBatch(images.slice(mid));
      return {
        items: [...left.items, ...right.items],
        billTo: mergeBillTo(left.billTo, right.billTo),
      };
    }
    throw new Error("A single page produced too much text for one AI response. Please crop or split it.");
  }

  return {
    items: normalizeAiItems(data.items),
    billTo: hasAnyBillTo(data.bill_to) ? data.bill_to : null,
  };
}

// ---------- per-sheet AI assist for ambiguous column mapping (Step 2) ----------
// Calls /api/extract-pdf with kind: "sheet" (Gemini) using plain-text rows.
const MAX_AI_TEXT_ROWS = 400;

function computeAoaWidth(aoa) {
  const sample = aoa.slice(0, Math.min(aoa.length, 30));
  return Math.max(1, ...sample.map((r) => (r ? r.length : 0)));
}

function rowsToPlainText(rows) {
  return rows
    .map((row, i) => {
      const cells = (row || []).map((c) => (c === undefined || c === null || c === "" ? "" : String(c).trim()));
      return `Row ${i + 1}: ${cells.length ? cells.join(" | ") : "(blank)"}`;
    })
    .join("\n");
}

async function callGeminiSheet({ mode, headerLine, rows }) {
  const response = await fetch("/api/extract-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      kind: "sheet",
      mode,
      headerLine,
      rowsText: rowsToPlainText(rows),
      rowCount: rows.length,
      max_tokens: 8192,
    }),
  });

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Server returned an unreadable response (status ${response.status}).`);
  }

  if (!response.ok) {
    throw new Error(data?.error?.message || `Request failed (status ${response.status}).`);
  }

  // Truncation split fallback for long sheets
  if (data.truncated) {
    if (rows.length > 20) {
      const mid = Math.ceil(rows.length / 2);
      const left = await callGeminiSheet({ mode, headerLine, rows: rows.slice(0, mid) });
      const right = await callGeminiSheet({ mode, headerLine, rows: rows.slice(mid) });
      if (mode === "split") {
        return { rows: [...left.rows, ...right.rows] };
      }
      return {
        items: [...left.items, ...right.items],
        billTo: mergeBillTo(left.billTo, right.billTo),
      };
    }
    throw new Error("The AI response was truncated on this sheet.");
  }

  if (mode === "split") {
    return { rows: Array.isArray(data.rows) ? data.rows : [] };
  }
  return {
    items: normalizeAiItems(data.items),
    billTo: hasAnyBillTo(data.bill_to) ? data.bill_to : null,
  };
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

// ---------- build the final workbook from the embedded template ----------
// The two people who can sign a quotation. Keyed by the value stored in formInfo.signatory.
const SIGNATORIES = {
  rajesh: { name: "Rajesh", designation: "Marketing Manager", number: "+91 98407 46553" },
  saravanan: { name: "Saravanan", designation: "Marketing Manager", number: "+91 72008 00040" },
};

// Excel sheet names: max 31 chars, and can't contain \ / ? * [ ] : — and must be
// unique within the workbook. This sanitizes a proposed name and de-dupes it against
// names already handed out (tracked via `used`).
function sanitizeSheetName(rawName, fallback, used) {
  let base = String(rawName || fallback || "Sheet")
    .replace(/[\\/?*[\]:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) base = fallback || "Sheet";
  let candidate = base.slice(0, 31).trim();
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${n})`;
    const trimmedBase = base.slice(0, Math.max(1, 31 - suffix.length)).trim();
    candidate = `${trimmedBase}${suffix}`;
    n++;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

// Clones a worksheet (values, styles, column widths, row heights, merges) into a new
// tab of the SAME workbook. ExcelJS has no built-in "duplicate worksheet" call, and
// copying a worksheet's internal .model across two different Workbook instances would
// leave its style references pointing at the wrong workbook's style table — so this
// only ever clones within one workbook, where cell.style assignment re-registers
// correctly against that workbook's own style manager.
function cloneWorksheetWithinWorkbook(wb, sourceWs, newName) {
  const newWs = wb.addWorksheet(newName, {
    views: sourceWs.views,
    pageSetup: sourceWs.pageSetup,
  });

  const colCount = sourceWs.columnCount || sourceWs.actualColumnCount || 20;
  for (let c = 1; c <= colCount; c++) {
    const srcCol = sourceWs.getColumn(c);
    if (srcCol && srcCol.width) newWs.getColumn(c).width = srcCol.width;
  }

  const rowCount = sourceWs.rowCount || sourceWs.actualRowCount || 0;
  for (let r = 1; r <= rowCount; r++) {
    const srcRow = sourceWs.getRow(r);
    const dstRow = newWs.getRow(r);
    dstRow.style = cloneStyle(srcRow.style); // row style first — it is applied to the row's existing cells
    if (srcRow.height) dstRow.height = srcRow.height;
    const width = Math.max(srcRow.cellCount || 0, colCount);
    for (let c = 1; c <= width; c++) {
      const srcCell = srcRow.getCell(c);
      const dstCell = dstRow.getCell(c);
      dstCell.value = srcCell.value;
      dstCell.style = srcCell.style;
    }
    dstRow.commit();
  }

  const merges = (sourceWs.model && sourceWs.model.merges) || [];
  merges.forEach((m) => {
    try {
      newWs.mergeCellsWithoutStyle(m); // keep each hidden cell's own border
    } catch (e) {
      /* already merged as part of a wider range, fine */
    }
  });

  return newWs;
}

// ---- template geometry (see TEMPLATE_B64: the A-Z Office Suppliers sheet with ONE item row) ----
const ITEM_ROW = 23; //        the template's single pre-styled item row
const FOOTER_LAST_ROW = 38; // last row of the footer block (Authorised Signatory) in the template
const SHEET_COLS = 9; //       columns A..I

const cloneStyle = (s) => JSON.parse(JSON.stringify(s || {}));

// Moves rows fromRow..lastRow by `delta` rows (positive = down), carrying values, styles,
// heights and merged ranges. ExcelJS's spliceRows()/duplicateRow() don't re-index merged
// ranges, and unMergeCells() resets the border of every hidden cell inside a merge (which
// would break the box borders of this template) — so the rows are captured first, their
// merges dropped, and everything is re-written at the new position, with the merges
// re-declared WITHOUT touching cell styles.
function relocateRows(ws, fromRow, lastRow, delta, maxCol) {
  if (!delta) return;
  const MERGE = 1; // ExcelJS ValueType.Merge
  const rows = [];
  for (let r = fromRow; r <= lastRow; r++) {
    const row = ws.getRow(r);
    const cells = [];
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      cells.push({ v: cell.type === MERGE ? null : cell.value, s: cloneStyle(cell.style) });
    }
    rows.push({ h: row.height, rs: cloneStyle(row.style), cells });
  }
  const moved = [];
  ((ws.model && ws.model.merges) || []).forEach((m) => {
    const [a, b] = m.split(":");
    const top = parseInt(a.replace(/\D/g, ""), 10);
    const bottom = parseInt((b || a).replace(/\D/g, ""), 10);
    if (top >= fromRow && bottom <= lastRow) moved.push(m);
  });
  moved.forEach((m) => ws.unMergeCells(m));
  for (let r = fromRow; r <= lastRow; r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= maxCol; c++) {
      const cell = row.getCell(c);
      cell.value = null;
      cell.style = {};
    }
    row.height = undefined;
    row.style = {};
  }
  rows.forEach((src, i) => {
    const row = ws.getRow(fromRow + i + delta);
    row.style = cloneStyle(src.rs); // row style first — it is applied to the row's existing cells
    src.cells.forEach((c, j) => {
      const cell = row.getCell(j + 1);
      cell.value = c.v;
      cell.style = cloneStyle(c.s);
    });
    row.height = src.h;
  });
  moved.forEach((m) => {
    const [a, b] = m.split(":");
    const shift = (addr) => addr.replace(/(\d+)/, (n) => String(parseInt(n, 10) + delta));
    ws.mergeCellsWithoutStyle(`${shift(a)}:${shift(b)}`);
  });
}

// The recipient block of the template is five full-width rows (A9:I13), each with its own
// font size: company / address line 1 / address line 2 / contact name / mobile + email.
// Wording follows the supplier's own quotations ("Name:...", "Mobile No :... Email :...").
// A third address line (the Address box allows 3) is appended to the second row.
function buildRecipientBlock(formInfo) {
  const trim = (s) => (s || "").trim();
  const addressLines = (formInfo.address || "").split("\n").map((s) => s.trim()).filter(Boolean);
  const mobile = trim(formInfo.mobile);
  const email = trim(formInfo.email);
  const contact = [];
  if (mobile) contact.push(`Mobile No :${mobile}`);
  if (email) contact.push(`Email :${email}`);
  const name = trim(formInfo.contactName);
  return {
    company: trim(formInfo.companyName) || null,
    address1: addressLines[0] || null,
    address2: addressLines.slice(1).join(", ") || null,
    name: name ? `Name:${name}` : null,
    contact: contact.join(" ") || null,
  };
}

// Fills ONE worksheet (already holding the template's pristine layout) with one
// sheet's worth of items + the shared quotation header/footer info. Extracted so the
// same fill logic can run once per tab when a source workbook has multiple sheets.
//
// A-Z Office Suppliers template layout (every block is a medium-bordered box):
//   Rows 1-7    — letterhead (title + five merged address lines)
//   Row 8       — "TO:" (A8:B8) and the date box (H8)
//   Rows 9-13   — recipient block, each row merged A:I (see buildRecipientBlock)
//   A15         — subject line (rich text: "Sub : " red, the rest black)
//   A19         — greeting line 2 ("your requirement of <category> Products.")
//   Row 22      — table header: S.No | Product Name | Qty | Uom | Basic Rate | Total Basic | Gst | Gst Rate | Total
//   Row 23      — the template's single pre-styled item row (Total Basic / Gst Rate / Total wired as formulas)
//   Below       — grand-total SUM row, Terms & Conditions (merged A:I), contact line (merged
//                 A:I, two rows), "For A-Z Office Suppliers", and the Authorised Signatory block.
// Everything below the item row is relocated down by (items - 1) rows.
const SUBJECT_FONT = { bold: true, size: 16, name: "Times New Roman", family: 1, color: { theme: 1 } };

function fillQuotationSheet(ws, items, formInfo) {
  // ---- header block ----
  const to = buildRecipientBlock(formInfo);
  const dateStr = formatDateDMY(formInfo.date);
  const category = formInfo.category.trim() || "Items";
  ws.getCell("A9").value = to.company;
  ws.getCell("A10").value = to.address1;
  ws.getCell("A11").value = to.address2;
  ws.getCell("A12").value = to.name;
  ws.getCell("A13").value = to.contact;
  ws.getCell("H8").value = `Date:${dateStr}`;
  ws.getCell("A15").value = {
    richText: [{ text: "Sub : " }, { font: SUBJECT_FONT, text: `Quotation For ${category} Items.` }],
  };
  ws.getCell("A19").value = `your requirement of ${category} Products.`;

  // ---- item rows: the template ships with ONE; push the footer down and clone its look ----
  const N = Math.max(items.length, 1);
  const rowShift = N - 1;
  if (rowShift > 0) {
    relocateRows(ws, ITEM_ROW + 1, FOOTER_LAST_ROW, rowShift, SHEET_COLS);
    const src = ws.getRow(ITEM_ROW);
    for (let i = 1; i <= rowShift; i++) {
      const dst = ws.getRow(ITEM_ROW + i);
      dst.style = cloneStyle(src.style);
      for (let c = 1; c <= SHEET_COLS; c++) dst.getCell(c).style = cloneStyle(src.getCell(c).style);
      dst.height = src.height; // undefined => Excel auto-fits the row (long product names wrap)
    }
  }

  // ---- authorised signatory + contact line ----
  const sig = SIGNATORIES[formInfo.signatory] || SIGNATORIES.rajesh;
  const contactNum = sig.number.replace(/^\+91\s*/, "");
  ws.getCell(`A${31 + rowShift}`).value = `If you have any doubt about this price quote, please feel free to contact ${contactNum}`;
  ws.getCell(`A${36 + rowShift}`).value = `Name: ${sig.name}`;
  ws.getCell(`A${37 + rowShift}`).value = `Designation : ${sig.designation}`;
  ws.getCell(`A${38 + rowShift}`).value = `Number: ${sig.number}`;

  if (items.length === 0) ws.getCell(`A${ITEM_ROW}`).value = null;
  items.forEach((it, i) => {
    const r = ITEM_ROW + i;
    ws.getCell(`A${r}`).value = i + 1;
    ws.getCell(`B${r}`).value = it.material;
    ws.getCell(`C${r}`).value = it.qty === "" ? null : Number(it.qty);
    ws.getCell(`D${r}`).value = it.uom;
    // Basic Rate: filled from the source file's rate/price column when one was
    // detected or mapped; otherwise left blank for manual entry in Excel.
    ws.getCell(`E${r}`).value = it.rate === "" || it.rate === undefined || it.rate === null ? null : Number(it.rate);
    ws.getCell(`F${r}`).value = { formula: `C${r}*E${r}` };
    const normGstPct = normalizeGst(it.gst) ?? 0;
    ws.getCell(`G${r}`).value = normGstPct / 100; // stored as a fraction, e.g. 0.18
    ws.getCell(`H${r}`).value = { formula: `F${r}*G${r}` };
    ws.getCell(`I${r}`).value = { formula: `F${r}+H${r}` };
  });

  const sumR = ITEM_ROW + N;
  ws.getCell(`I${sumR}`).value = { formula: `SUM(I${ITEM_ROW}:I${sumR - 1})` };

  // The template's print area is fixed; make it follow the real last row so the footer
  // (terms, signatory) is always inside it however many items there are.
  // (ExcelJS writes the area as "$" + the string given, so the row "$" is spelled out here
  // to get a fully absolute $A$1:$I$n reference.)
  ws.pageSetup.printArea = `A$1:I$${FOOTER_LAST_ROW + rowShift}`;
}

// ---- build the final workbook, one quotation tab per source sheet ----
// sheetResults: [{ name, items }, ...] — one entry per source sheet, in order.
async function buildMultiWorkbookAsync(sheetResults, formInfo) {
  const ExcelJSLib = await loadExcelJS();
  const wb = new ExcelJSLib.Workbook();
  await wb.xlsx.load(base64ToArrayBuffer(TEMPLATE_B64));
  const templateWs = wb.worksheets[0];

  const usedNames = new Set();
  const names = sheetResults.map((res, i) =>
    sanitizeSheetName(
      res.name ? `Quotation - ${res.name}` : `Quotation ${i + 1}`,
      `Quotation ${i + 1}`,
      usedNames
    )
  );

  // Give the template sheet a throwaway temporary name first, so cloning from it
  // below can never collide with one of the final tab names we just generated.
  templateWs.name = `__template__${Date.now()}`;

  // Clone pristine (unfilled) copies for every sheet after the first, BEFORE any
  // filling happens — filling mutates row count via spliceRows/duplicateRow, so the
  // template must stay untouched until all the clones exist.
  const worksheets = [templateWs];
  for (let i = 1; i < sheetResults.length; i++) {
    worksheets.push(cloneWorksheetWithinWorkbook(wb, templateWs, names[i]));
  }
  templateWs.name = names[0];

  worksheets.forEach((ws, i) => fillQuotationSheet(ws, sheetResults[i].items, formInfo));

  return wb.xlsx.writeBuffer();
}

function downloadArrayBuffer(buffer, fileName) {
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ---------- UI bits ----------
function StepDot({ n, active, done }) {
  return (
    <div className="flex items-center gap-2">
      <div
        className="flex items-center justify-center rounded-full w-7 h-7 text-sm"
        style={{
          backgroundColor: done ? C.ink : active ? C.gold : C.paperDark,
          color: done || active ? "#fff" : C.muted,
          border: `1px solid ${done ? C.ink : active ? C.gold : C.border}`,
        }}
      >
        {done ? <Check size={14} /> : n}
      </div>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="block mb-4">
      <div className="text-sm mb-1" style={{ color: C.text, fontWeight: 600 }}>{label}</div>
      {hint && <div className="text-xs mb-1" style={{ color: C.muted }}>{hint}</div>}
      {children}
    </label>
  );
}

const selectStyle = {
  border: `1px solid ${C.border}`,
  backgroundColor: "#fff",
  color: C.text,
};

function RepeatModePicker({ colors: C, prevSheet, onReuse, onFresh }) {
  if (!prevSheet) return null;
  if (prevSheet.usedAiExtract) {
    return (
      <div
        className="mb-4 px-4 py-3 rounded flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{ backgroundColor: C.paper, border: `1px solid ${C.border}` }}
      >
        <div className="flex items-center gap-2" style={{ color: C.text }}>
          <Sparkles size={14} style={{ color: C.gold }} />
          <span>
            Previous sheet (<strong>{prevSheet.name}</strong>) used AI extraction, so its column mapping
            wasn&apos;t reused. Auto-detected columns are shown below — or use AI extract again.
          </span>
        </div>
      </div>
    );
  }
  return (
    <div
      className="mb-4 px-4 py-3 rounded flex flex-wrap items-center justify-between gap-3"
      style={{ backgroundColor: C.paper, border: `1px solid ${C.border}` }}
    >
      <div className="flex items-center gap-2 text-xs" style={{ color: C.text }}>
        <Copy size={14} style={{ color: C.gold }} />
        <span>
          Same column layout as <strong>{prevSheet.name}</strong>?
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onReuse}
          className="px-3 py-1 rounded text-xs"
          style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600 }}
        >
          Reuse previous mapping
        </button>
        <button
          type="button"
          onClick={onFresh}
          className="px-3 py-1 rounded text-xs"
          style={{ backgroundColor: "#fff", color: C.muted, border: `1px solid ${C.border}`, fontWeight: 600 }}
        >
          Map separately
        </button>
      </div>
    </div>
  );
}

// Reverts a single item row back to its pre-match name and rate.
function revertItemMatch(it) {
  if (!it?._match) return it;
  const { _match, ...rest } = it;
  return {
    ...rest,
    material: _match.originalName,
    rate: _match.originalRate,
  };
}

// Reverts all matched rows in an array.
function revertAllItemMatches(list) {
  return list.map((it) => (it._match ? revertItemMatch(it) : it));
}

function sameRate(a, b) {
  if (a === "" || a === null || a === undefined || b === "" || b === null || b === undefined) {
    return false;
  }
  const na = Number(a);
  const nb = Number(b);
  if (Number.isNaN(na) || Number.isNaN(nb)) return false;
  return Math.abs(na - nb) < 0.01;
}

export default function QuotationBuilder() {
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [aoa, setAoa] = useState(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [columns, setColumns] = useState([]);
  const [map, setMap] = useState({ slno: null, material: null, qty: null, uom: null, rate: null, gst: null, remarks: null, brand: null });
  const [combined, setCombined] = useState(false);
  const [appendRemarks, setAppendRemarks] = useState(true);
  const [items, setItems] = useState([]);
  const [usedAiExtract, setUsedAiExtract] = useState(false);
  const [lastMappingConfig, setLastMappingConfig] = useState(null); // { name, headerRow, map, combined, appendRemarks, usedAiExtract }
  const [currentBillTo, setCurrentBillTo] = useState(null);

  const [formInfo, setFormInfo] = useState({
    signatory: "rajesh",
    companyName: "",
    address: "",
    contactName: "",
    mobile: "",
    email: "",
    date: new Date().toISOString().slice(0, 10),
    category: "",
    fileName: "Quotation.xlsx",
  });

  const fileInputRef = useRef(null);
  const pdfInputRef = useRef(null);
  const [dragOverExcel, setDragOverExcel] = useState(false);
  const [dragOverPdf, setDragOverPdf] = useState(false);
  const [pdfProcessing, setPdfProcessing] = useState(false);
  const [pdfProgress, setPdfProgress] = useState("");
  const [aiAction, setAiAction] = useState(null); // null | "split" | "extract"

  // Multi-sheet workflow: [{ name, rows, sourceFileName }]
  const [sheetQueue, setSheetQueue] = useState([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [sheetResults, setSheetResults] = useState([]); // [{ name, items, usedAiExtract, billTo, sourceFileName }]

  // Purchase History & Customer Matching state (Neon Postgres — optional / graceful if unconfigured)
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [matchingProducts, setMatchingProducts] = useState(false);
  const [matchSummary, setMatchSummary] = useState(null); // { text, isError }
  const [autoDetectNote, setAutoDetectNote] = useState("");
  const [searchClue, setSearchClue] = useState("");
  const [revertSnapshot, setRevertSnapshot] = useState(null); // snapshot of items before "Revert all"
  const autoDetectedKeyRef = useRef("");

  // Master Stock Item GST% catalog state (Neon Postgres — optional / graceful if unconfigured)
  const [gstCatalogCount, setGstCatalogCount] = useState(0);
  const [matchingGst, setMatchingGst] = useState(false);
  const [gstSummary, setGstSummary] = useState(null); // { text, isError }
  const gstAutoMatchedKeyRef = useRef("");

  const loadGstCatalogSummary = useCallback(async () => {
    try {
      const resp = await fetch("/api/gst-catalog?summary=1");
      if (!resp.ok) return 0;
      const data = await resp.json().catch(() => null);
      if (!data || data.configured === false) return 0;
      const count = Number(data.totalCount) || 0;
      setGstCatalogCount(count);
      return count;
    } catch {
      return 0;
    }
  }, []);

  const loadCustomers = useCallback(async () => {
    try {
      const resp = await fetch("/api/customers");
      if (resp.status === 503) {
        setDbConfigured(false);
        setCustomers([]);
        return { configured: false, customers: [] };
      }
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        // Keep silent on mount if API endpoint isn't running locally (e.g. `vite dev` without `vercel dev`).
        if (data?.configured === false) {
          setDbConfigured(false);
        }
        return { configured: false, customers: [] };
      }
      if (data.configured === false) {
        setDbConfigured(false);
        setCustomers([]);
        return { configured: false, customers: [] };
      }
      setDbConfigured(true);
      const list = Array.isArray(data.customers) ? data.customers : [];
      setCustomers(list);
      return { configured: true, customers: list };
    } catch {
      setDbConfigured(false);
      return { configured: false, customers: [] };
    }
  }, []);

  useEffect(() => {
    loadCustomers();
    loadGstCatalogSummary();
  }, [loadCustomers, loadGstCatalogSummary]);

  const recompute = (data, hRow, mapping, combinedFlag, appendFlag = appendRemarks) => {
    const built = buildItems(data, hRow, mapping, combinedFlag, appendFlag);
    setItems(built);
  };

  const loadSheetForMapping = (sheetEntry) => {
    const rows = sheetEntry.rows;
    const hRow = detectHeaderRow(rows);
    const cols = buildColumns(rows, hRow);
    const autoMapping = autoMap(rows, hRow);
    const isCombined = detectCombined(rows, hRow, autoMapping);
    setAoa(rows);
    setHeaderRow(hRow);
    setColumns(cols);
    setMap(autoMapping);
    setCombined(isCombined);
    setUsedAiExtract(false);
    setCurrentBillTo(null);
    setRevertSnapshot(null);
    setMatchSummary(null);
    setAutoDetectNote("");
    setSearchClue("");
    setSelectedCustomer(null);
    autoDetectedKeyRef.current = "";
    setGstSummary(null);
    gstAutoMatchedKeyRef.current = "";
    const built = buildItems(rows, hRow, autoMapping, isCombined, appendRemarks);
    setItems(built);
  };

  const reusePreviousMapping = () => {
    if (!aoa || !lastMappingConfig || lastMappingConfig.usedAiExtract) return;
    const hRow = Math.min(lastMappingConfig.headerRow, Math.max(0, aoa.length - 1));
    const cols = buildColumns(aoa, hRow);
    const clampedMap = {};
    Object.entries(lastMappingConfig.map).forEach(([k, v]) => {
      clampedMap[k] = v != null && v < cols.length ? v : null;
    });
    setHeaderRow(hRow);
    setColumns(cols);
    setMap(clampedMap);
    setCombined(lastMappingConfig.combined);
    setAppendRemarks(lastMappingConfig.appendRemarks);
    setUsedAiExtract(false);
    recompute(aoa, hRow, clampedMap, lastMappingConfig.combined, lastMappingConfig.appendRemarks);
  };

  const resetToAutoMapping = () => {
    if (!aoa) return;
    const hRow = detectHeaderRow(aoa);
    const cols = buildColumns(aoa, hRow);
    const autoMapping = autoMap(aoa, hRow);
    const isCombined = detectCombined(aoa, hRow, autoMapping);
    setHeaderRow(hRow);
    setColumns(cols);
    setMap(autoMapping);
    setCombined(isCombined);
    setUsedAiExtract(false);
    recompute(aoa, hRow, autoMapping, isCombined, appendRemarks);
  };

  // Multi-file Excel upload: reads every dropped/selected .xlsx/.xls file,
  // queues every non-empty sheet with unique tab names, and preserves sourceFileName.
  const handleFiles = async (fileList) => {
    setError("");
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;

    const queued = [];
    const usedTabNames = new Set();
    const skippedFiles = [];

    for (const file of files) {
      if (!/\.(xlsx|xls)$/i.test(file.name)) {
        skippedFiles.push(`${file.name} (not .xlsx/.xls)`);
        continue;
      }
      try {
        const buffer = await file.arrayBuffer();
        const wb = XLSX.read(new Uint8Array(buffer), { type: "array" });
        const nonEmptySheets = wb.SheetNames.map((rawSheetName) => {
          const ws = wb.Sheets[rawSheetName];
          const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
          return { rawSheetName, rows };
        }).filter((s) => s.rows && s.rows.length > 0);

        if (nonEmptySheets.length === 0) {
          skippedFiles.push(`${file.name} (empty)`);
          continue;
        }

        const fileLabel = file.name.replace(/\.[^/.]+$/, "").trim();
        for (const s of nonEmptySheets) {
          const proposed =
            files.length > 1 ? `${fileLabel} - ${s.rawSheetName}` : s.rawSheetName;
          const uniqueName = sanitizeSheetName(proposed, s.rawSheetName, usedTabNames);
          queued.push({
            name: uniqueName,
            rawName: s.rawSheetName,
            rows: s.rows,
            sourceFileName: file.name,
          });
        }
      } catch {
        skippedFiles.push(`${file.name} (unreadable)`);
      }
    }

    if (queued.length === 0) {
      setError(
        skippedFiles.length > 0
          ? `Couldn't read any valid sheets (${skippedFiles.join(", ")}).`
          : "These files look empty. Please try different Excel files."
      );
      return;
    }

    if (skippedFiles.length > 0) {
      setError(`Some files were skipped: ${skippedFiles.join(", ")}. Loaded ${queued.length} sheet${queued.length === 1 ? "" : "s"}.`);
    }

    const displaySource =
      files.length === 1 ? files[0].name : `${files.length} Excel files (${queued.length} sheets)`;
    setSourceName(displaySource);
    setSheetQueue(queued);
    setSheetIndex(0);
    setSheetResults([]);
    setLastMappingConfig(null);
    loadSheetForMapping(queued[0]);
    setStep(2);
  };

  const IMAGE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

  // Multi-file PDF & Image upload: accepts any mix of PDFs and JPG/PNG/WEBP images,
  // shows combined "Reading page X of Y…" progress, merges all items into one Step 3 list,
  // and keeps the earliest detected bill_to.
  const handlePdfFiles = async (fileList) => {
    setError("");
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;

    const validFiles = files.filter((file) => {
      const isImage = IMAGE_TYPES.includes(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      return isImage || isPdf;
    });

    if (validFiles.length === 0) {
      setError("Please choose PDF, JPG, PNG, or WEBP files.");
      return;
    }

    setPdfProcessing(true);
    setPdfProgress("Preparing files…");

    try {
      // Phase 1: render/read all files into JPEG base64 page images.
      const allImages = [];
      let totalEstimatedPages = 0;

      // Quick pass: render PDFs & images sequentially with informative progress.
      for (let fIdx = 0; fIdx < validFiles.length; fIdx++) {
        const file = validFiles[fIdx];
        const isImage = IMAGE_TYPES.includes(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);
        if (isImage) {
          totalEstimatedPages++;
          setPdfProgress(
            `Preparing file ${fIdx + 1} of ${validFiles.length} (${totalEstimatedPages} page${totalEstimatedPages === 1 ? "" : "s"})…`
          );
          const img = await imageFileToPageImage(file);
          allImages.push(img);
        } else {
          const buf = await file.arrayBuffer();
          const pdfImages = await pdfToPageImages(buf, (p, n) => {
            setPdfProgress(
              `Rendering ${file.name} (page ${p} of ${n})…`
            );
          });
          totalEstimatedPages += pdfImages.length;
          allImages.push(...pdfImages);
        }
      }

      if (allImages.length === 0) {
        setError("No readable pages were found in the selected files.");
        return;
      }

      // Phase 2: extract items + billTo with combined page progress.
      const { items: extracted, billTo } = await extractItemsFromPdf(allImages, (msg) => {
        setPdfProgress(msg);
      });

      if (extracted.length === 0) {
        setError(
          "Couldn't find any items in these files. Please check them or try the Excel upload instead."
        );
        return;
      }

      const displaySource =
        validFiles.length === 1
          ? validFiles[0].name
          : `${validFiles.length} files (${allImages.length} pages)`;

      setSourceName(displaySource);
      setAoa(null);
      setItems(extracted);
      setCurrentBillTo(billTo);
      setUsedAiExtract(true);
      setRevertSnapshot(null);
      setMatchSummary(null);
      setAutoDetectNote("");
      setSearchClue("");
      setSelectedCustomer(null);
      autoDetectedKeyRef.current = "";
      setGstSummary(null);
      gstAutoMatchedKeyRef.current = "";
      setSheetQueue([{ name: validFiles[0].name, rows: null, sourceFileName: validFiles[0].name }]);
      setSheetIndex(0);
      setSheetResults([]);
      setStep(3);
    } catch (err) {
      const detail = err?.message ? ` (${err.message})` : "";
      setError(
        `Couldn't extract items automatically${detail}. Please try again or use the Excel upload instead.`
      );
    } finally {
      setPdfProcessing(false);
      setPdfProgress("");
    }
  };

  const onHeaderRowChange = (newRow) => {
    if (!aoa) return;
    const cols = buildColumns(aoa, newRow);
    const autoMapping = autoMap(aoa, newRow);
    const isCombined = detectCombined(aoa, newRow, autoMapping);
    setHeaderRow(newRow);
    setColumns(cols);
    setMap(autoMapping);
    setCombined(isCombined);
    setUsedAiExtract(false);
    recompute(aoa, newRow, autoMapping, isCombined);
  };

  const onMapChange = (field, value) => {
    const v = value === "" ? null : parseInt(value, 10);
    const newMap = { ...map, [field]: v };
    setMap(newMap);
    setUsedAiExtract(false);
    recompute(aoa, headerRow, newMap, combined);
  };

  const onCombinedToggle = (checked) => {
    setCombined(checked);
    setUsedAiExtract(false);
    recompute(aoa, headerRow, map, checked);
  };

  const onAppendRemarksToggle = (checked) => {
    setAppendRemarks(checked);
    const built = buildItems(aoa, headerRow, map, combined, checked);
    setItems(built);
  };

  // "Split with AI" — sends this sheet's raw rows to Gemini (kind: "sheet", mode: "split")
  const handleSplitWithAI = async () => {
    if (!aoa) return;
    setError("");
    const dataRows = aoa.slice(headerRow + 1);
    if (dataRows.length === 0) {
      setError("No data rows to send to AI on this sheet.");
      return;
    }
    if (dataRows.length > MAX_AI_TEXT_ROWS) {
      setError(
        `This sheet has ${dataRows.length} rows — too many for AI split in one go. Please map columns manually, or split the sheet to under ${MAX_AI_TEXT_ROWS} rows.`
      );
      return;
    }
    setAiAction("split");
    try {
      const headerLine = (aoa[headerRow] || []).filter(Boolean).join(" | ") || "(no header text detected)";
      const { rows: parsed } = await callGeminiSheet({
        mode: "split",
        headerLine,
        rows: dataRows,
      });
      if (!Array.isArray(parsed) || parsed.length !== dataRows.length) {
        throw new Error("The AI's response didn't line up with this sheet's rows.");
      }

      const width = computeAoaWidth(aoa);
      const newAoa = aoa.map((row) => (row ? row.slice() : []));
      newAoa[headerRow] = newAoa[headerRow] ? newAoa[headerRow].slice() : [];
      newAoa[headerRow][width] = "Item (AI split)";
      newAoa[headerRow][width + 1] = "Qty (AI split)";
      newAoa[headerRow][width + 2] = "Unit (AI split)";

      parsed.forEach((entry, i) => {
        const [desc, qty, uom] = Array.isArray(entry) ? entry : ["", null, ""];
        const r = headerRow + 1 + i;
        if (!newAoa[r]) newAoa[r] = [];
        newAoa[r][width] = String(desc ?? "").trim();
        const q = qty === null || qty === undefined || qty === "" ? null : parseNumeric(qty);
        newAoa[r][width + 1] = q === null ? "" : q;
        newAoa[r][width + 2] = String(uom ?? "").trim();
      });

      const newMap = { ...map, material: width, qty: width + 1, uom: width + 2 };
      const cols = buildColumns(newAoa, headerRow);
      setAoa(newAoa);
      setColumns(cols);
      setMap(newMap);
      setCombined(false);
      setUsedAiExtract(false);
      recompute(newAoa, headerRow, newMap, false);
    } catch (err) {
      const detail = err?.message ? ` (${err.message})` : "";
      setError(`Couldn't split this sheet with AI${detail}. Please try again or map columns manually.`);
    } finally {
      setAiAction(null);
    }
  };

  // "Extract with AI" — skips mapping and lands straight on step 3, setting usedAiExtract = true.
  const handleExtractWithAI = async () => {
    if (!aoa) return;
    setError("");
    const dataRows = aoa.slice(headerRow + 1);
    if (dataRows.length === 0) {
      setError("No data rows to send to AI on this sheet.");
      return;
    }
    if (dataRows.length > MAX_AI_TEXT_ROWS) {
      setError(
        `This sheet has ${dataRows.length} rows — too many for AI extract in one go. Please map columns manually, or split the sheet to under ${MAX_AI_TEXT_ROWS} rows.`
      );
      return;
    }
    setAiAction("extract");
    try {
      const headerLine = (aoa[headerRow] || []).filter(Boolean).join(" | ") || "(no header text detected)";
      const { items: built, billTo } = await callGeminiSheet({
        mode: "extract",
        headerLine,
        rows: dataRows,
      });
      if (built.length === 0) {
        setError("Couldn't find any items on this sheet with AI. Please try mapping columns manually.");
        return;
      }
      setItems(built);
      setCurrentBillTo(billTo);
      setUsedAiExtract(true);
      setRevertSnapshot(null);
      setMatchSummary(null);
      autoDetectedKeyRef.current = "";
      setGstSummary(null);
      gstAutoMatchedKeyRef.current = "";
      setStep(3);
    } catch (err) {
      const detail = err?.message ? ` (${err.message})` : "";
      setError(`Couldn't extract items from this sheet with AI${detail}. Please try again or map columns manually.`);
    } finally {
      setAiAction(null);
    }
  };

  // Applies customer details into blank fields on formInfo when auto-detected or chosen.
  const applyCustomerToForm = useCallback((cust) => {
    if (!cust) return;
    setFormInfo((f) => ({
      ...f,
      companyName: f.companyName || cust.name || "",
      address: f.address || cust.address || "",
      contactName: f.contactName || cust.contactName || "",
      mobile: f.mobile || cust.mobile || "",
      email: f.email || cust.email || "",
    }));
  }, []);

  // Calls /api/match-products for a customer against the given clean item list.
  const runProductMatching = useCallback(async (cust, sourceItems) => {
    if (!cust || !Array.isArray(sourceItems) || sourceItems.length === 0) return;
    setMatchingProducts(true);
    setMatchSummary(null);
    setRevertSnapshot(null);

    try {
      const payloadItems = sourceItems.map((it, index) => ({
        index,
        name: String(it.material ?? "").trim(),
      }));

      const resp = await fetch("/api/match-products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: cust.id, items: payloadItems }),
      });

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        throw new Error(data?.error?.message || `Matching failed (status ${resp.status}).`);
      }

      const matchByIdx = new Map();
      (data.matches || []).forEach((m) => {
        matchByIdx.set(m.index, m);
      });

      let appliedRates = 0;
      let conflictCount = 0;

      setItems((prev) =>
        prev.map((it, idx) => {
          const hit = matchByIdx.get(idx);
          if (!hit) return it;

          const baseName = it._match ? it._match.originalName : it.material;
          const baseRate = it._match ? it._match.originalRate : it.rate;
          const dbRate = hit.rate != null && !Number.isNaN(Number(hit.rate)) ? Number(hit.rate) : null;

          let nextRate = baseRate;
          let rateStatus = "none";

          if (dbRate !== null) {
            if (baseRate === "" || baseRate === null || baseRate === undefined) {
              nextRate = dbRate;
              rateStatus = "auto-applied";
              appliedRates++;
            } else if (sameRate(baseRate, dbRate)) {
              nextRate = baseRate;
              rateStatus = "none"; // same rate -> no conflict prompt
            } else {
              nextRate = baseRate; // keep uploaded rate untouched until user decides
              rateStatus = "conflict";
              conflictCount++;
            }
          }

          return {
            ...it,
            material: hit.matchedName,
            rate: nextRate,
            uom: it.uom || hit.uom || "",
            _match: {
              originalName: baseName,
              matchedName: hit.matchedName,
              method: hit.method || "exact",
              dbRate,
              dbBillDate: hit.billDate || null,
              originalRate: baseRate,
              rateStatus,
              nameReverted: false,
            },
          };
        })
      );

      const parts = [];
      const totalMatched = data.matches?.length || 0;
      parts.push(
        `${totalMatched} matched (${data.exactCount || 0} exact, ${data.aiCount || 0} AI)`
      );
      if (appliedRates > 0) parts.push(`${appliedRates} rate${appliedRates === 1 ? "" : "s"} auto-filled`);
      if (conflictCount > 0) parts.push(`${conflictCount} rate conflict${conflictCount === 1 ? "" : "s"} to review`);
      if (data.notice) parts.push(data.notice);

      setMatchSummary({ text: parts.join(" · "), isError: false });
    } catch (err) {
      setMatchSummary({
        text: err?.message || "Couldn't match products right now.",
        isError: true,
      });
    } finally {
      setMatchingProducts(false);
    }
  }, []);

  const handleSelectCustomer = useCallback(
    async (cust) => {
      // Revert prior customer matches cleanly before applying the new customer's matches.
      const cleanItems = revertAllItemMatches(items);
      setItems(cleanItems);
      setSelectedCustomer(cust);
      setAutoDetectNote("");
      setSearchClue("");
      setRevertSnapshot(null);
      applyCustomerToForm(cust);
      await runProductMatching(cust, cleanItems);
    },
    [items, applyCustomerToForm, runProductMatching]
  );

  const handleClearCustomer = () => {
    setSelectedCustomer(null);
    setAutoDetectNote("");
    setMatchSummary(null);
    setSearchClue("");
    // Keep any revert snapshot untouched if user cleared after reverting; otherwise clear matches cleanly.
    const hasMatches = items.some((it) => it._match);
    if (hasMatches) {
      setRevertSnapshot(items.map((it) => ({ ...it, _match: it._match ? { ...it._match } : undefined })));
      setItems((prev) => revertAllItemMatches(prev));
    }
  };

  const handleRematch = async () => {
    if (!selectedCustomer) return;
    const cleanItems = revertAllItemMatches(items);
    setItems(cleanItems);
    await runProductMatching(selectedCustomer, cleanItems);
  };

  // Auto-detect customer when arriving on Step 3 (works for Excel, PDF, and Image).
  useEffect(() => {
    if (step !== 3) return;
    if (!dbConfigured || customers.length === 0) return;

    const currentEntry = sheetQueue[sheetIndex];
    const sheetKey = `${sheetIndex}:${currentEntry?.name || sourceName}:${usedAiExtract ? "ai" : "map"}`;
    if (autoDetectedKeyRef.current === sheetKey) return;
    autoDetectedKeyRef.current = sheetKey;

    if (selectedCustomer) return;

    let cluePayload = {};
    if (aoa) {
      const excelClue = extractExcelBillToClues(
        aoa,
        headerRow,
        currentEntry?.sourceFileName || sourceName,
        currentEntry?.rawName || currentEntry?.name || ""
      );
      cluePayload = {
        billTo: currentBillTo || excelClue,
        sourceFileName: currentEntry?.sourceFileName || sourceName,
        sheetName: currentEntry?.rawName || currentEntry?.name || "",
        allText: excelClue.allText,
        clue: currentBillTo?.companyName || excelClue.clue,
      };
    } else {
      cluePayload = {
        billTo: currentBillTo,
        sourceFileName: currentEntry?.sourceFileName || sourceName,
        sheetName: "",
        allText: "",
        clue: currentBillTo?.companyName || "",
      };
    }

    const result = autoDetectCustomer(customers, cluePayload);
    if (result.status === "matched" && result.customer) {
      setSelectedCustomer(result.customer);
      setAutoDetectNote(`Auto-detected via ${result.reason}`);
      setSearchClue("");
      applyCustomerToForm(result.customer);
      runProductMatching(result.customer, items);
    } else if (result.status === "ambiguous") {
      setSearchClue(result.clue || "");
      setAutoDetectNote(
        `Multiple saved customers matched "${result.clue}" (${result.candidates.length} branches) — please pick the right one below.`
      );
    }
  }, [
    step,
    dbConfigured,
    customers,
    sheetQueue,
    sheetIndex,
    sourceName,
    usedAiExtract,
    aoa,
    headerRow,
    currentBillTo,
    selectedCustomer,
    items,
    applyCustomerToForm,
    runProductMatching,
  ]);

  // Conflict & Revert / Undo handlers
  const matchedCount = useMemo(() => items.filter((it) => Boolean(it._match)).length, [items]);
  const unresolvedConflicts = useMemo(
    () => items.filter((it) => it._match?.rateStatus === "conflict"),
    [items]
  );

  const resolveAllConflicts = (choice) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it._match?.rateStatus !== "conflict") return it;
        if (choice === "previous" && it._match.dbRate != null) {
          return {
            ...it,
            rate: it._match.dbRate,
            _match: { ...it._match, rateStatus: "used-previous" },
          };
        }
        return {
          ...it,
          rate: it._match.originalRate,
          _match: { ...it._match, rateStatus: "kept-uploaded" },
        };
      })
    );
  };

  const toggleRowRate = (idx, choice) => {
    setItems((prev) => {
      const next = [...prev];
      const it = next[idx];
      if (!it?._match) return prev;
      if (choice === "previous" && it._match.dbRate != null) {
        next[idx] = {
          ...it,
          rate: it._match.dbRate,
          _match: { ...it._match, rateStatus: "used-previous" },
        };
      } else {
        const nextStatus = it._match.rateStatus === "auto-applied" ? "none" : "kept-uploaded";
        next[idx] = {
          ...it,
          rate: it._match.originalRate,
          _match: { ...it._match, rateStatus: nextStatus },
        };
      }
      return next;
    });
  };

  const revertSingleRow = (idx) => {
    setItems((prev) => {
      const next = [...prev];
      next[idx] = revertItemMatch(next[idx]);
      return next;
    });
  };

  const revertAllMatches = () => {
    if (matchedCount === 0) return;
    const snap = items.map((it) => ({
      ...it,
      _match: it._match ? { ...it._match } : undefined,
    }));
    setRevertSnapshot(snap);
    setItems((prev) => revertAllItemMatches(prev));
  };

  const undoRevertAll = () => {
    if (!revertSnapshot) return;
    setItems(revertSnapshot);
    setRevertSnapshot(null);
  };

  const runGstMatching = useCallback(async (sourceItems, { force = false } = {}) => {
    if (!Array.isArray(sourceItems) || sourceItems.length === 0) return;
    const candidates = sourceItems
      .map((it, index) => ({ index, name: String(it.material ?? "").trim(), it }))
      .filter(({ name, it }) => name !== "" && !it.gstFromSource && (force || !it._gstMatch));

    if (candidates.length === 0) return;

    setMatchingGst(true);
    setGstSummary(null);
    try {
      const resp = await fetch("/api/match-gst", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: candidates.map(({ index, name }) => ({ index, name })),
        }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) {
        throw new Error(data?.error?.message || `GST lookup failed (status ${resp.status}).`);
      }

      const byIdx = new Map();
      (data.matches || []).forEach((m) => byIdx.set(m.index, m));

      let changedCount = 0;
      setItems((prev) =>
        prev.map((it, idx) => {
          const hit = byIdx.get(idx);
          if (!hit || it.gstFromSource) return it;
          const prevGst = it._gstMatch ? it._gstMatch.originalGst : it.gst;
          if (Number(prevGst) !== Number(hit.gstRate)) changedCount++;
          return {
            ...it,
            gst: hit.gstRate,
            _gstMatch: {
              originalGst: prevGst,
              matchedGst: hit.gstRate,
              matchedName: hit.matchedName,
              method: hit.method || "exact",
            },
          };
        })
      );

      const parts = [
        `GST: ${data.matches?.length || 0} matched (${data.exactCount || 0} exact, ${data.aiCount || 0} AI)`,
      ];
      if (changedCount > 0) {
        parts.push(`${changedCount} updated from ${DEFAULT_GST}% default`);
      }
      if (data.notice) parts.push(data.notice);
      setGstSummary({ text: parts.join(" · "), isError: false });
    } catch (err) {
      setGstSummary({
        text: err?.message || "Couldn't auto-fill GST% right now.",
        isError: true,
      });
    } finally {
      setMatchingGst(false);
    }
  }, []);

  // Auto-apply GST% from master catalog when arriving on Step 3 (only for rows without a source GST column).
  useEffect(() => {
    if (step !== 3) return;
    if (!dbConfigured || gstCatalogCount <= 0) return;

    const currentEntry = sheetQueue[sheetIndex];
    const sheetKey = `${sheetIndex}:${currentEntry?.name || sourceName}:${usedAiExtract ? "ai" : "map"}`;
    if (gstAutoMatchedKeyRef.current === sheetKey) return;
    gstAutoMatchedKeyRef.current = sheetKey;

    runGstMatching(items);
  }, [step, dbConfigured, gstCatalogCount, sheetQueue, sheetIndex, sourceName, usedAiExtract, items, runGstMatching]);

  const gstMatchedCount = useMemo(() => items.filter((it) => Boolean(it._gstMatch)).length, [items]);
  const gstMissingSourceCount = useMemo(
    () => items.filter((it) => !it.gstFromSource && String(it.material ?? "").trim() !== "").length,
    [items]
  );

  const revertSingleGst = (idx) => {
    setItems((prev) => {
      const next = [...prev];
      const it = next[idx];
      if (!it?._gstMatch) return prev;
      const { _gstMatch, ...rest } = it;
      next[idx] = { ...rest, gst: _gstMatch.originalGst };
      return next;
    });
  };

  const revertAllGst = () => {
    setItems((prev) =>
      prev.map((it) => {
        if (!it._gstMatch) return it;
        const { _gstMatch, ...rest } = it;
        return { ...rest, gst: _gstMatch.originalGst };
      })
    );
    setGstSummary(null);
  };

  const updateItem = (i, field, value) => {
    setItems((prev) => {
      const next = [...prev];
      const cur = next[i];
      if (field === "gst") {
        // Manual GST edit always overrides any auto-matched GST% suggestion.
        const { _gstMatch, ...rest } = cur;
        next[i] = { ...rest, gst: value, gstFromSource: false };
      } else {
        next[i] = { ...cur, [field]: value, flagged: field === "qty" ? false : cur.flagged };
      }
      return next;
    });
  };

  const removeItem = (i) => setItems((prev) => prev.filter((_, idx) => idx !== i));
  const addItem = () => setItems((prev) => [...prev, { material: "", qty: "", uom: "", gst: DEFAULT_GST, gstFromSource: false, rate: "", flagged: false }]);

  const flaggedCount = items.filter((it) => it.flagged).length;
  const isMultiSheet = sheetQueue.length > 1;
  const currentSheetName = sheetQueue[sheetIndex]?.name || sourceName;

  const noConfidentMapping = map.material == null || map.qty == null;
  const ambiguousMapping = combined || noConfidentMapping;

  // Fix Step 4 -> Back duplicate sheet bug: write directly at sheetResults[sheetIndex].
  const finishSheetOrContinue = () => {
    const updatedResults = [...sheetResults];
    updatedResults[sheetIndex] = {
      name: currentSheetName,
      items,
      usedAiExtract,
      billTo: currentBillTo,
      sourceFileName: sheetQueue[sheetIndex]?.sourceFileName || sourceName,
    };

    setLastMappingConfig({
      name: currentSheetName,
      headerRow,
      map,
      combined,
      appendRemarks,
      usedAiExtract,
    });

    const isLastSheet = sheetIndex + 1 >= sheetQueue.length;
    if (!isLastSheet) {
      const nextIndex = sheetIndex + 1;
      setSheetResults(updatedResults);
      setSheetIndex(nextIndex);
      loadSheetForMapping(sheetQueue[nextIndex]);
      setStep(2);
      return;
    }

    setSheetResults(updatedResults);
    const guessCategory = sourceName
      .replace(/\.[^/.]+$/, "")
      .replace(/[_\-]+/g, " ")
      .trim();
    setFormInfo((f) => ({
      ...f,
      category: f.category || guessCategory,
      fileName: f.fileName && f.fileName !== "Quotation.xlsx"
        ? f.fileName
        : `Quotation - ${guessCategory || "Items"}.xlsx`,
    }));
    setStep(4);
  };

  const [generating, setGenerating] = useState(false);

  const generate = async () => {
    setError("");
    setGenerating(true);
    try {
      const buffer = await buildMultiWorkbookAsync(sheetResults, formInfo);
      const name = formInfo.fileName.trim() || "Quotation.xlsx";
      downloadArrayBuffer(buffer, name.endsWith(".xlsx") ? name : `${name}.xlsx`);
      setStep(5);
    } catch {
      setError("Something went wrong generating the file. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const startOver = () => {
    setStep(1);
    setError("");
    setSourceName("");
    setAoa(null);
    setHeaderRow(0);
    setColumns([]);
    setMap({ slno: null, material: null, qty: null, uom: null, rate: null, gst: null, remarks: null, brand: null });
    setCombined(false);
    setAppendRemarks(true);
    setItems([]);
    setUsedAiExtract(false);
    setLastMappingConfig(null);
    setCurrentBillTo(null);
    setSheetQueue([]);
    setSheetIndex(0);
    setSheetResults([]);
    setSelectedCustomer(null);
    setMatchSummary(null);
    setAutoDetectNote("");
    setSearchClue("");
    setRevertSnapshot(null);
    autoDetectedKeyRef.current = "";
    setGstSummary(null);
    gstAutoMatchedKeyRef.current = "";
    setFormInfo({
      signatory: "rajesh",
      companyName: "",
      address: "",
      contactName: "",
      mobile: "",
      email: "",
      date: new Date().toISOString().slice(0, 10),
      category: "",
      fileName: "Quotation.xlsx",
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (pdfInputRef.current) pdfInputRef.current.value = "";
  };

  const rowCountOptions = useMemo(() => {
    if (!aoa) return [];
    const n = Math.min(aoa.length, 25);
    return Array.from({ length: n }, (_, i) => i);
  }, [aoa]);

  const totalFinalItems = useMemo(() => {
    if (sheetResults.length > 0) {
      return sheetResults.reduce((sum, s) => sum + (s?.items?.length || 0), 0);
    }
    return items.length;
  }, [sheetResults, items]);

  const steps = ["Upload", "Map columns", "Review items", "Quote details", "Download"];

  return (
    <div className="min-h-screen w-full" style={{ backgroundColor: C.paper, color: C.text }}>
      <div className="max-w-4xl mx-auto px-6 py-10">
        <header className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-xs tracking-wide mb-1" style={{ color: C.gold, fontWeight: 700 }}>
              A-Z OFFICE SUPPLIERS
            </div>
            <h1 className="text-3xl mb-1" style={{ fontFamily: SERIF, color: C.inkDark }}>
              Quotation Builder
            </h1>
            <p className="text-sm" style={{ color: C.muted }}>
              Drop in any supplier list — single or multiple files, any layout or column order.
              It always comes out in your exact quotation format: same letterhead, terms and
              signatory block, only the data changes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPurchaseModalOpen(true)}
            className="px-3.5 py-2 rounded text-xs flex items-center gap-2 shrink-0"
            style={{
              backgroundColor: C.card,
              color: C.inkDark,
              border: `1px solid ${C.border}`,
              fontWeight: 600,
            }}
            aria-label="Open Customer Purchase History"
          >
            <Database size={14} style={{ color: C.gold }} />
            <span>Purchase History</span>
            {dbConfigured && customers.length > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-full text-xs"
                style={{ backgroundColor: C.goldSoft, color: C.inkDark, fontWeight: 700 }}
              >
                {customers.length}
              </span>
            )}
          </button>
        </header>

        {/* step indicator */}
        <div className="flex items-center gap-2 mb-8 flex-wrap">
          {steps.map((label, i) => (
            <React.Fragment key={label}>
              <div className="flex items-center gap-2">
                <StepDot n={i + 1} active={step === i + 1} done={step > i + 1} />
                <span className="text-sm" style={{ color: step === i + 1 ? C.inkDark : C.muted, fontWeight: step === i + 1 ? 700 : 400 }}>
                  {label}
                </span>
              </div>
              {i < steps.length - 1 && <div className="w-6 h-px" style={{ backgroundColor: C.border }} />}
            </React.Fragment>
          ))}
        </div>

        {error && (
          <div className="mb-6 px-4 py-3 rounded flex items-start gap-2" role="alert" style={{ backgroundColor: C.dangerSoft, border: `1px solid ${C.danger}` }}>
            <AlertTriangle size={18} style={{ color: C.danger, marginTop: 2, flexShrink: 0 }} />
            <div className="text-sm" style={{ color: C.danger }}>{error}</div>
          </div>
        )}

        {/* STEP 1: Excel multi-file upload */}
        {step === 1 && (
          <div
            className="rounded-lg p-10 text-center transition-colors"
            style={{
              backgroundColor: dragOverExcel ? C.goldSoft : C.card,
              border: `2px dashed ${dragOverExcel ? C.gold : C.border}`,
            }}
            aria-label="Upload Excel files dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverExcel(true);
            }}
            onDragLeave={() => setDragOverExcel(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverExcel(false);
              if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
            }}
          >
            <div className="flex justify-center mb-4">
              <div className="rounded-full p-4" style={{ backgroundColor: C.goldSoft }}>
                <Upload size={28} style={{ color: C.gold }} />
              </div>
            </div>
            <h2 className="text-lg mb-2" style={{ fontFamily: SERIF }}>Upload source Excel file(s)</h2>
            <p className="text-sm mb-6" style={{ color: C.muted }}>
              Select or drop one or more spreadsheets — every non-empty sheet is queued with its own tab.
              Supports .xlsx and .xls.
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
              className="px-5 py-2 rounded text-sm"
              style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600 }}
            >
              Choose Excel file(s)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              multiple
              aria-label="Choose Excel files"
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                e.target.value = "";
                if (picked.length) handleFiles(picked);
              }}
            />
            <p className="text-xs mt-4" style={{ color: C.muted }}>or drag and drop one or more Excel files here</p>
          </div>
        )}

        {/* STEP 1b: PDF / Image multi-file upload */}
        {step === 1 && (
          <div
            className="rounded-lg p-10 text-center mt-4 transition-colors"
            style={{
              backgroundColor: dragOverPdf ? C.goldSoft : C.card,
              border: `2px dashed ${dragOverPdf ? C.gold : C.border}`,
              opacity: pdfProcessing ? 0.8 : 1,
            }}
            aria-label="Upload PDF or image files dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              if (!pdfProcessing) setDragOverPdf(true);
            }}
            onDragLeave={() => setDragOverPdf(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverPdf(false);
              if (pdfProcessing) return;
              if (e.dataTransfer.files?.length) handlePdfFiles(e.dataTransfer.files);
            }}
          >
            <div className="flex justify-center mb-4">
              <div className="rounded-full p-4" style={{ backgroundColor: C.goldSoft }}>
                <FileText size={28} style={{ color: C.gold }} />
              </div>
            </div>
            <h2 className="text-lg mb-2" style={{ fontFamily: SERIF }}>Upload source PDF or image file(s)</h2>
            <p className="text-sm mb-6" style={{ color: C.muted }}>
              Typed item lists, scanned forms, or photographed handwritten notes — mix PDFs, JPG, PNG, and WEBP together.
              All pages are merged into one review list.
            </p>
            <button
              type="button"
              onClick={() => !pdfProcessing && pdfInputRef.current && pdfInputRef.current.click()}
              disabled={pdfProcessing}
              className="px-5 py-2 rounded text-sm"
              style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600 }}
            >
              {pdfProcessing ? pdfProgress || "Reading files…" : "Choose PDF / image file(s)"}
            </button>
            <input
              ref={pdfInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              multiple
              aria-label="Choose PDF or image files"
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                e.target.value = "";
                if (picked.length) handlePdfFiles(picked);
              }}
            />
            <p className="text-xs mt-4" style={{ color: C.muted }}>or drag and drop multiple PDFs / photos here</p>
          </div>
        )}

        {/* STEP 2: mapping */}
        {step === 2 && aoa && (
          <div className="rounded-lg p-6" style={{ backgroundColor: C.card, border: `1px solid ${C.border}` }}>
            <div className="flex items-center gap-2 mb-1">
              <FileSpreadsheet size={16} style={{ color: C.gold }} />
              <span className="text-sm" style={{ color: C.muted }}>
                {sheetQueue[sheetIndex]?.sourceFileName || sourceName}
              </span>
            </div>
            <h2 className="text-lg mb-1" style={{ fontFamily: SERIF }}>Confirm column mapping</h2>
            {isMultiSheet && (
              <p className="text-sm mb-4" style={{ color: C.gold, fontWeight: 600 }}>
                Sheet {sheetIndex + 1} of {sheetQueue.length}: {currentSheetName}
              </p>
            )}
            {!isMultiSheet && <div className="mb-4" />}

            {sheetIndex > 0 && lastMappingConfig && (
              <RepeatModePicker
                colors={C}
                prevSheet={lastMappingConfig}
                onReuse={reusePreviousMapping}
                onFresh={resetToAutoMapping}
              />
            )}

            {ambiguousMapping && aoa && (
              <div className="mb-4 px-4 py-3 rounded flex items-start gap-3" style={{ backgroundColor: C.goldSoft, border: `1px solid ${C.gold}` }}>
                <Sparkles size={18} style={{ color: C.gold, marginTop: 2, flexShrink: 0 }} />
                <div className="flex-1">
                  <div className="text-sm" style={{ color: C.inkDark, fontWeight: 600 }}>
                    {combined && noConfidentMapping
                      ? "This sheet's columns look mixed up — quantity and unit seem combined, and the item/quantity columns weren't confidently detected."
                      : combined
                      ? "Quantity and unit look combined in one column on this sheet."
                      : "The item name or quantity column couldn't be confidently detected on this sheet."}
                  </div>
                  <div className="text-xs mt-1 mb-2" style={{ color: C.muted }}>
                    Gemini AI can read this sheet&apos;s raw rows and sort it out — either fill in the mapping below for you to
                    confirm, or skip straight to a finished item list.
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleSplitWithAI}
                      disabled={aiAction !== null}
                      className="px-3 py-1.5 rounded text-xs flex items-center gap-1"
                      style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600, opacity: aiAction !== null ? 0.7 : 1 }}
                    >
                      <Wand2 size={13} /> {aiAction === "split" ? "Splitting…" : "Split with AI"}
                    </button>
                    <button
                      type="button"
                      onClick={handleExtractWithAI}
                      disabled={aiAction !== null}
                      className="px-3 py-1.5 rounded text-xs flex items-center gap-1"
                      style={{ backgroundColor: "#fff", color: C.ink, border: `1px solid ${C.ink}`, fontWeight: 600, opacity: aiAction !== null ? 0.7 : 1 }}
                    >
                      <Sparkles size={13} /> {aiAction === "extract" ? "Extracting…" : "Extract with AI"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            <Field label="Header row" hint="The row that contains column titles like 'Item', 'Qty', 'Unit'. Change this if it was detected incorrectly.">
              <select
                value={headerRow}
                onChange={(e) => onHeaderRowChange(parseInt(e.target.value, 10))}
                className="w-full px-3 py-2 rounded text-sm"
                style={selectStyle}
              >
                {rowCountOptions.map((r) => (
                  <option key={r} value={r}>
                    Row {r + 1}: {(aoa[r] || []).filter(Boolean).slice(0, 5).join(" | ") || "(blank)"}
                  </option>
                ))}
              </select>
            </Field>

            {map.qty == null && !combined && (
              <div className="mb-4 px-4 py-3 rounded flex items-start gap-2" style={{ backgroundColor: C.dangerSoft, border: `1px solid ${C.danger}` }}>
                <AlertTriangle size={18} style={{ color: C.danger, marginTop: 2, flexShrink: 0 }} />
                <div className="text-sm" style={{ color: C.danger }}>
                  No quantity column detected. Items will be imported with a blank quantity — map a &ldquo;Quantity column&rdquo; below, or fill quantities in manually on the next step.
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
              <Field label="S.No column" hint="Optional — will be renumbered automatically either way">
                <select value={map.slno ?? ""} onChange={(e) => onMapChange("slno", e.target.value)} className="w-full px-3 py-2 rounded text-sm" style={selectStyle}>
                  <option value="">(none — auto-number)</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="Brand column" hint='Optional — shown as "Brand-Product name"'>
                <select value={map.brand ?? ""} onChange={(e) => onMapChange("brand", e.target.value)} className="w-full px-3 py-2 rounded text-sm" style={selectStyle}>
                  <option value="">(none)</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="Product name column" hint="Required">
                <select value={map.material ?? ""} onChange={(e) => onMapChange("material", e.target.value)} className="w-full px-3 py-2 rounded text-sm" style={selectStyle}>
                  <option value="">— select —</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="Description column" hint='Optional — shown as "Product name (Description)"'>
                <select value={map.remarks ?? ""} onChange={(e) => onMapChange("remarks", e.target.value)} className="w-full px-3 py-2 rounded text-sm" style={selectStyle}>
                  <option value="">(none)</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="Quantity column" hint="Strongly recommended — leave unmapped only if you'll fill quantities in manually">
                <select value={map.qty ?? ""} onChange={(e) => onMapChange("qty", e.target.value)} className="w-full px-3 py-2 rounded text-sm" style={selectStyle}>
                  <option value="">— select —</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="Unit / UOM column" hint={combined ? "Disabled — combined mode is on below" : "Optional if quantity and unit are combined"}>
                <select
                  value={map.uom ?? ""}
                  onChange={(e) => onMapChange("uom", e.target.value)}
                  disabled={combined}
                  className="w-full px-3 py-2 rounded text-sm"
                  style={{ ...selectStyle, opacity: combined ? 0.5 : 1 }}
                >
                  <option value="">(none)</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="Rate / Price column" hint="Optional — if the source file has a rate, it fills Basic Rate automatically; otherwise left blank to fill in Excel">
                <select value={map.rate ?? ""} onChange={(e) => onMapChange("rate", e.target.value)} className="w-full px-3 py-2 rounded text-sm" style={selectStyle}>
                  <option value="">(none — leave blank)</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>

              <Field label="GST % column" hint={`Optional — defaults to ${DEFAULT_GST}% per item if not mapped`}>
                <select value={map.gst ?? ""} onChange={(e) => onMapChange("gst", e.target.value)} className="w-full px-3 py-2 rounded text-sm" style={selectStyle}>
                  <option value="">(none — use default)</option>
                  {columns.map((c) => (
                    <option key={c.idx} value={c.idx}>{c.letter}: {c.label}</option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="mt-2 mb-1 flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={combined} onChange={(e) => onCombinedToggle(e.target.checked)} />
                Quantity and unit are combined in one cell (e.g. &ldquo;10 kg&rdquo;, &ldquo;5 Pocket&rdquo;)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={appendRemarks} onChange={(e) => onAppendRemarksToggle(e.target.checked)} />
                Append the description column to the item name, in brackets
              </label>
            </div>

            <div className="flex justify-between mt-6">
              <button type="button" onClick={startOver} className="px-4 py-2 rounded text-sm flex items-center gap-1" style={{ color: C.muted, border: `1px solid ${C.border}` }}>
                <ArrowLeft size={14} /> Start over
              </button>
              <button
                type="button"
                disabled={map.material == null}
                onClick={() => setStep(3)}
                className="px-5 py-2 rounded text-sm flex items-center gap-1"
                style={{
                  backgroundColor: map.material == null ? C.border : C.ink,
                  color: "#fff",
                  fontWeight: 600,
                  opacity: map.material == null ? 0.7 : 1,
                }}
              >
                Review items <ArrowRight size={14} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: preview & edit + Customer Purchase History Match */}
        {step === 3 && (
          <div className="rounded-lg p-6" style={{ backgroundColor: C.card, border: `1px solid ${C.border}` }}>
            <h2 className="text-lg mb-1" style={{ fontFamily: SERIF }}>Review the parsed items</h2>
            {isMultiSheet && (
              <p className="text-sm mb-1" style={{ color: C.gold, fontWeight: 600 }}>
                Sheet {sheetIndex + 1} of {sheetQueue.length}: {currentSheetName}
              </p>
            )}
            <p className="text-sm mb-4" style={{ color: C.muted }}>
              {items.length} item{items.length === 1 ? "" : "s"} found.
              {flaggedCount > 0 ? ` ${flaggedCount} row${flaggedCount === 1 ? "" : "s"} highlighted below couldn't be split into quantity + unit automatically — fix them here.` : " Everything parsed cleanly."}
            </p>

            {/* Searchable Customer Picker */}
            <CustomerPicker
              colors={C}
              customers={customers}
              dbConfigured={dbConfigured}
              selectedCustomer={selectedCustomer}
              onSelectCustomer={handleSelectCustomer}
              onClearCustomer={handleClearCustomer}
              onRematch={handleRematch}
              matching={matchingProducts}
              matchSummary={matchSummary}
              autoDetectNote={autoDetectNote}
              initialSearchClue={searchClue}
              onOpenPurchaseHistory={() => setPurchaseModalOpen(true)}
            />

            {/* Rate conflict prompt banner */}
            {unresolvedConflicts.length > 0 && (
              <div
                className="mb-4 px-4 py-3 rounded flex flex-wrap items-center justify-between gap-3"
                style={{ backgroundColor: C.goldSoft, border: `1px solid ${C.gold}` }}
              >
                <div className="flex items-start gap-2 text-sm" style={{ color: C.inkDark }}>
                  <AlertTriangle size={16} style={{ color: C.gold, marginTop: 2, flexShrink: 0 }} />
                  <span>
                    <strong>{unresolvedConflicts.length}</strong> item
                    {unresolvedConflicts.length === 1 ? " has a" : "s have"} different rate
                    {unresolvedConflicts.length === 1 ? "" : "s"} than the customer&apos;s previous bill.
                    Uploaded rates are kept untouched until you choose.
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => resolveAllConflicts("uploaded")}
                    className="px-3 py-1.5 rounded text-xs"
                    style={{ backgroundColor: "#fff", color: C.inkDark, border: `1px solid ${C.border}`, fontWeight: 600 }}
                  >
                    Keep Uploaded Rate
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveAllConflicts("previous")}
                    className="px-3 py-1.5 rounded text-xs"
                    style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600 }}
                  >
                    Use Previous Rate
                  </button>
                </div>
              </div>
            )}

            {/* Revert all / Undo / GST% bar */}
            {(matchedCount > 0 || revertSnapshot || gstMatchedCount > 0 || (dbConfigured && gstCatalogCount > 0 && gstMissingSourceCount > 0) || matchingGst || gstSummary) && (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {matchedCount > 0 && (
                  <button
                    type="button"
                    onClick={revertAllMatches}
                    className="px-3 py-1.5 rounded text-xs flex items-center gap-1"
                    style={{ backgroundColor: "#fff", color: C.ink, border: `1px solid ${C.border}`, fontWeight: 600 }}
                  >
                    <RotateCcw size={12} /> Revert all ({matchedCount})
                  </button>
                )}
                {revertSnapshot && (
                  <button
                    type="button"
                    onClick={undoRevertAll}
                    className="px-3 py-1.5 rounded text-xs flex items-center gap-1"
                    style={{ backgroundColor: C.goodSoft, color: C.good, border: `1px solid ${C.good}`, fontWeight: 600 }}
                  >
                    <Undo2 size={12} /> Undo ({revertSnapshot.filter((it) => it._match).length})
                  </button>
                )}
                {dbConfigured && gstCatalogCount > 0 && gstMissingSourceCount > 0 && (
                  <button
                    type="button"
                    onClick={() => runGstMatching(items, { force: true })}
                    disabled={matchingGst}
                    className="px-3 py-1.5 rounded text-xs flex items-center gap-1"
                    style={{
                      backgroundColor: "#fff",
                      color: C.inkDark,
                      border: `1px solid ${C.border}`,
                      fontWeight: 600,
                      opacity: matchingGst ? 0.6 : 1,
                    }}
                  >
                    <Percent size={12} style={{ color: C.gold }} />
                    {matchingGst ? "Matching GST%…" : "Auto-fill GST%"}
                  </button>
                )}
                {gstMatchedCount > 0 && (
                  <button
                    type="button"
                    onClick={revertAllGst}
                    className="px-3 py-1.5 rounded text-xs flex items-center gap-1"
                    style={{ backgroundColor: "#fff", color: C.muted, border: `1px solid ${C.border}`, fontWeight: 600 }}
                  >
                    <RotateCcw size={12} /> Revert GST ({gstMatchedCount})
                  </button>
                )}
                {gstSummary && (
                  <span
                    className="text-xs px-2 py-1 rounded"
                    style={{
                      backgroundColor: gstSummary.isError ? C.dangerSoft : C.goodSoft,
                      color: gstSummary.isError ? C.danger : C.good,
                    }}
                  >
                    {gstSummary.text}
                  </span>
                )}
              </div>
            )}

            <div className="overflow-x-auto mb-4 rounded" style={{ border: `1px solid ${C.border}` }}>
              <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ backgroundColor: C.paperDark }}>
                    <th className="px-2 py-2 text-left" style={{ width: 40 }}>#</th>
                    <th className="px-2 py-2 text-left">Product name</th>
                    <th className="px-2 py-2 text-left" style={{ width: 80 }}>Qty</th>
                    <th className="px-2 py-2 text-left" style={{ width: 90 }}>Uom</th>
                    <th className="px-2 py-2 text-left" style={{ width: 130 }}>Rate</th>
                    <th className="px-2 py-2 text-left" style={{ width: 92 }}>Gst %</th>
                    <th className="px-2 py-2" style={{ width: 40 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, i) => {
                    const m = it._match;
                    const nameChanged = m && m.originalName !== m.matchedName;
                    return (
                      <tr
                        key={i}
                        style={{
                          backgroundColor: it.flagged
                            ? C.dangerSoft
                            : m?.rateStatus === "conflict"
                            ? "#FBF4E4"
                            : i % 2
                            ? "#fff"
                            : C.paper,
                          borderTop: `1px solid ${C.border}`,
                        }}
                      >
                        <td className="px-2 py-1 align-top pt-2" style={{ color: C.muted }}>{i + 1}</td>
                        <td className="px-2 py-1 align-top">
                          <input
                            value={it.material}
                            onChange={(e) => updateItem(i, "material", e.target.value)}
                            aria-label={`Product name for row ${i + 1}`}
                            className="w-full px-2 py-1 rounded text-sm"
                            style={{ border: `1px solid ${C.border}`, backgroundColor: "#fff" }}
                          />
                          {m && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded"
                                style={{
                                  backgroundColor: m.method === "exact" ? C.goodSoft : C.goldSoft,
                                  color: m.method === "exact" ? C.good : C.inkDark,
                                  fontWeight: 600,
                                }}
                              >
                                <CheckCircle2 size={11} />
                                {m.method === "exact" ? "Exact match" : "AI match"}
                              </span>
                              {nameChanged && (
                                <span style={{ color: C.muted }}>was: &ldquo;{m.originalName}&rdquo;</span>
                              )}
                              <button
                                type="button"
                                onClick={() => revertSingleRow(i)}
                                className="underline"
                                style={{ color: C.ink, fontWeight: 600 }}
                                aria-label={`Revert match for row ${i + 1}`}
                              >
                                Revert
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1 align-top">
                          <input
                            type="number"
                            value={it.qty}
                            onChange={(e) => updateItem(i, "qty", e.target.value === "" ? "" : parseFloat(e.target.value))}
                            aria-label={`Quantity for row ${i + 1}`}
                            className="w-full px-2 py-1 rounded text-sm"
                            style={{ border: `1px solid ${it.flagged ? C.danger : C.border}`, backgroundColor: "#fff" }}
                          />
                        </td>
                        <td className="px-2 py-1 align-top">
                          <input
                            value={it.uom}
                            onChange={(e) => updateItem(i, "uom", e.target.value)}
                            aria-label={`Unit for row ${i + 1}`}
                            className="w-full px-2 py-1 rounded text-sm"
                            style={{ border: `1px solid ${C.border}`, backgroundColor: "#fff" }}
                          />
                        </td>
                        <td className="px-2 py-1 align-top">
                          <input
                            type="number"
                            value={it.rate}
                            onChange={(e) => updateItem(i, "rate", e.target.value === "" ? "" : parseFloat(e.target.value))}
                            placeholder="—"
                            aria-label={`Rate for row ${i + 1}`}
                            className="w-full px-2 py-1 rounded text-sm"
                            style={{ border: `1px solid ${m?.rateStatus === "conflict" ? C.gold : C.border}`, backgroundColor: "#fff" }}
                          />
                          {m?.rateStatus === "auto-applied" && (
                            <div className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: C.good }}>
                              <span>Prev{m.dbBillDate ? ` (${m.dbBillDate})` : ""}</span>
                              <button
                                type="button"
                                onClick={() => toggleRowRate(i, "uploaded")}
                                className="underline"
                                style={{ color: C.muted }}
                                aria-label={`Undo applied rate for row ${i + 1}`}
                              >
                                Undo
                              </button>
                            </div>
                          )}
                          {m?.rateStatus === "conflict" && (
                            <div className="mt-1 flex flex-col gap-0.5 text-xs">
                              <span style={{ color: C.gold, fontWeight: 600 }}>
                                Prev: {formatCurrency(m.dbRate)}
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleRowRate(i, "previous")}
                                className="text-left underline"
                                style={{ color: C.ink, fontWeight: 600 }}
                              >
                                Use prev
                              </button>
                            </div>
                          )}
                          {m?.rateStatus === "used-previous" && (
                            <div className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: C.good }}>
                              <span>Used prev</span>
                              <button
                                type="button"
                                onClick={() => toggleRowRate(i, "uploaded")}
                                className="underline"
                                style={{ color: C.muted }}
                                aria-label={`Keep uploaded rate for row ${i + 1}`}
                              >
                                Undo
                              </button>
                            </div>
                          )}
                          {m?.rateStatus === "kept-uploaded" && m.dbRate != null && (
                            <div className="mt-1 text-xs">
                              <button
                                type="button"
                                onClick={() => toggleRowRate(i, "previous")}
                                className="underline"
                                style={{ color: C.muted }}
                              >
                                Use {formatCurrency(m.dbRate)}
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1 align-top">
                          <input
                            type="number"
                            value={it.gst}
                            onChange={(e) => updateItem(i, "gst", e.target.value === "" ? "" : parseFloat(e.target.value))}
                            aria-label={`GST percent for row ${i + 1}`}
                            className="w-full px-2 py-1 rounded text-sm"
                            style={{ border: `1px solid ${it._gstMatch ? C.gold : C.border}`, backgroundColor: "#fff" }}
                          />
                          {it._gstMatch && (
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
                              <span
                                style={{
                                  color: it._gstMatch.method === "exact" ? C.good : C.inkDark,
                                  fontWeight: 600,
                                }}
                                title={`Matched: ${it._gstMatch.matchedName}`}
                              >
                                {it._gstMatch.method === "exact" ? "Exact" : "AI"}
                              </span>
                              <button
                                type="button"
                                onClick={() => revertSingleGst(i)}
                                className="underline"
                                style={{ color: C.muted }}
                                aria-label={`Revert GST for row ${i + 1}`}
                              >
                                Revert
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1 text-center align-top pt-2">
                          <button
                            type="button"
                            onClick={() => removeItem(i)}
                            title="Remove row"
                            aria-label={`Remove row ${i + 1}`}
                          >
                            <Trash2 size={14} style={{ color: C.muted }} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <button type="button" onClick={addItem} className="text-sm flex items-center gap-1 mb-6" style={{ color: C.ink, fontWeight: 600 }}>
              <Plus size={14} /> Add row
            </button>

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => setStep(aoa ? 2 : 1)}
                className="px-4 py-2 rounded text-sm flex items-center gap-1"
                style={{ color: C.muted, border: `1px solid ${C.border}` }}
              >
                <ArrowLeft size={14} /> {aoa ? "Back to mapping" : "Back to upload"}
              </button>
              <button
                type="button"
                disabled={items.length === 0}
                onClick={finishSheetOrContinue}
                className="px-5 py-2 rounded text-sm flex items-center gap-1"
                style={{ backgroundColor: items.length === 0 ? C.border : C.ink, color: "#fff", fontWeight: 600 }}
              >
                {sheetIndex + 1 < sheetQueue.length ? (
                  <>Next sheet <ArrowRight size={14} /></>
                ) : (
                  <>Continue <ArrowRight size={14} /></>
                )}
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: quote details */}
        {step === 4 && (
          <div className="rounded-lg p-6" style={{ backgroundColor: C.card, border: `1px solid ${C.border}` }}>
            <h2 className="text-lg mb-1" style={{ fontFamily: SERIF }}>Quotation details</h2>
            <p className="text-sm mb-5" style={{ color: C.muted }}>
              This fills the fixed header of your quotation. Basic Rate is left blank in the sheet for you to fill in Excel unless already provided — GST% is pre-filled per item (edit it anytime in Review, or later in Excel). Total Basic, Gst Rate and Total are already wired to those cells.
              {sheetResults.length > 1
                ? ` These details are shared across all ${sheetResults.length} quotation tabs in the output file.`
                : ""}
            </p>

            <Field label="To — Company Name">
              <input
                value={formInfo.companyName}
                onChange={(e) => setFormInfo({ ...formInfo, companyName: e.target.value })}
                placeholder="Client Company Pvt Ltd"
                className="w-full px-3 py-2 rounded text-sm"
                style={selectStyle}
              />
            </Field>

            <Field label="Address" hint="Up to 3 lines: street, area, city/pincode.">
              <textarea
                rows={3}
                value={formInfo.address}
                onChange={(e) => setFormInfo({ ...formInfo, address: e.target.value })}
                placeholder={"5th Floor, Example Street\nSome Nagar\nChennai - 600 035"}
                className="w-full px-3 py-2 rounded text-sm"
                style={{ ...selectStyle }}
              />
            </Field>

            <Field label="Name" hint="Contact person at the recipient company (optional).">
              <input
                value={formInfo.contactName}
                onChange={(e) => setFormInfo({ ...formInfo, contactName: e.target.value })}
                placeholder="Contact person's name"
                className="w-full px-3 py-2 rounded text-sm"
                style={selectStyle}
              />
            </Field>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
              <Field label="Mobile Number">
                <input
                  value={formInfo.mobile}
                  onChange={(e) => setFormInfo({ ...formInfo, mobile: e.target.value })}
                  placeholder="044-0000000"
                  className="w-full px-3 py-2 rounded text-sm"
                  style={selectStyle}
                />
              </Field>

              <Field label="Email">
                <input
                  value={formInfo.email}
                  onChange={(e) => setFormInfo({ ...formInfo, email: e.target.value })}
                  placeholder="client@example.com"
                  className="w-full px-3 py-2 rounded text-sm"
                  style={selectStyle}
                />
              </Field>
            </div>

            <Field label="Date">
              <input
                type="date"
                value={formInfo.date}
                onChange={(e) => setFormInfo({ ...formInfo, date: e.target.value })}
                className="w-full px-3 py-2 rounded text-sm"
                style={selectStyle}
              />
            </Field>

            <Field label="Authorised signatory" hint="Shown at the bottom of the quotation.">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(SIGNATORIES).map(([key, s]) => {
                  const active = formInfo.signatory === key;
                  return (
                    <button
                      type="button"
                      key={key}
                      onClick={() => setFormInfo({ ...formInfo, signatory: key })}
                      className="text-left px-3 py-2 rounded"
                      style={{
                        border: `2px solid ${active ? C.gold : C.border}`,
                        backgroundColor: active ? C.goldSoft : "#fff",
                      }}
                    >
                      <div className="text-sm" style={{ fontWeight: 600, color: C.text }}>{s.name}</div>
                      <div className="text-xs" style={{ color: C.muted }}>{s.designation}</div>
                      <div className="text-xs" style={{ color: C.muted }}>{s.number}</div>
                    </button>
                  );
                })}
              </div>
            </Field>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
              <Field label="Subject" hint='Used as: "Sub : Quotation For ___ Items."'>
                <input
                  value={formInfo.category}
                  onChange={(e) => setFormInfo({ ...formInfo, category: e.target.value })}
                  placeholder="Stationery"
                  className="w-full px-3 py-2 rounded text-sm"
                  style={selectStyle}
                />
              </Field>
            </div>

            <Field label="Output file name">
              <input
                value={formInfo.fileName}
                onChange={(e) => setFormInfo({ ...formInfo, fileName: e.target.value })}
                className="w-full px-3 py-2 rounded text-sm"
                style={selectStyle}
              />
            </Field>

            <div className="flex justify-between mt-4">
              <button type="button" onClick={() => setStep(3)} className="px-4 py-2 rounded text-sm flex items-center gap-1" style={{ color: C.muted, border: `1px solid ${C.border}` }}>
                <ArrowLeft size={14} /> Back
              </button>
              <button
                type="button"
                onClick={generate}
                disabled={generating}
                className="px-5 py-2 rounded text-sm flex items-center gap-1"
                style={{ backgroundColor: C.gold, color: "#fff", fontWeight: 600, opacity: generating ? 0.7 : 1 }}
              >
                {generating ? "Generating…" : "Generate quotation"} <Download size={14} />
              </button>
            </div>
          </div>
        )}

        {/* STEP 5: done */}
        {step === 5 && (
          <div className="rounded-lg p-10 text-center" style={{ backgroundColor: C.card, border: `1px solid ${C.border}` }}>
            <div className="flex justify-center mb-4">
              <div className="rounded-full p-4" style={{ backgroundColor: C.goodSoft }}>
                <Check size={28} style={{ color: C.good }} />
              </div>
            </div>
            <h2 className="text-lg mb-2" style={{ fontFamily: SERIF }}>Quotation generated</h2>
            <p className="text-sm mb-6" style={{ color: C.muted }}>
              &ldquo;{formInfo.fileName}&rdquo; has been downloaded
              {sheetResults.length > 1
                ? ` with ${sheetResults.length} quotation tabs (one per sheet), totaling ${totalFinalItems} items`
                : ` with ${totalFinalItems} item${totalFinalItems === 1 ? "" : "s"}`}
              , built directly on the A-Z Office Suppliers template — same letterhead, terms and
              signatory block. Open it in Excel to verify or fill in Basic Rate — Total Basic, Gst Rate and Total will calculate automatically.
            </p>
            <button type="button" onClick={startOver} className="px-5 py-2 rounded text-sm flex items-center gap-2 mx-auto" style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600 }}>
              <RotateCcw size={14} /> Build another quotation
            </button>
          </div>
        )}
      </div>

      {/* Customer Purchase History Modal */}
      <PurchaseHistoryModal
        colors={C}
        serif={SERIF}
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        dbConfigured={dbConfigured}
        customers={customers}
        onCustomersChanged={loadCustomers}
        onGstCatalogChanged={loadGstCatalogSummary}
      />
    </div>
  );
}
