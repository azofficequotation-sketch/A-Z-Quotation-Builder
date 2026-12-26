// Vercel serverless function: extracts quotation line items (and buyer "Bill To" details)
// from PDF/photo page images (kind: "pages") or messy Excel rows (kind: "sheet") using Gemini.
// Uses GEMINI_API_KEY (optional override: GEMINI_MODEL, default: gemini-3.5-flash-lite).

import {
  DEFAULT_GEMINI_MODEL,
  extractJsonFromText,
  fetchGeminiWithRetry,
  safeParseJson,
} from "./_lib/gemini.js";

export const config = { maxDuration: 60 };

const MAX_OUTPUT_TOKENS = 8192;
const MAX_IMAGES_PER_REQUEST = 6;
const MAX_SHEET_CHARS = 120000;

const PAGES_PROMPT = `These images are pages from a customer/supplier item request — could be a printed/typed table, a quotation request, a scanned form, or a photographed handwritten note.

Extract:
1. The buyer / recipient "Bill To" details (if present — ignore the vendor/sender "A-Z Office Suppliers" itself).
2. Every requested line item.

Return ONLY valid JSON with no prose and no markdown fences, in this exact shape:
{
  "bill_to": {
    "companyName": "",
    "address": "",
    "contactName": "",
    "mobile": "",
    "email": ""
  },
  "items": [
    ["<item description>", <qty number or null>, "<unit or empty string>", <rate number or null>, <gst percent number or null>]
  ]
}

Rules:
- For "bill_to": extract only the buyer/client receiving the quote (if visible). Use "" for missing fields. Do NOT put "A-Z Office Suppliers" in bill_to.
- Merge multi-line details (name, size, material, spec, brand) for one item into a single description string.
- If a quantity, rate, or GST% is missing or truly unreadable, use null.
- For GST%, output the percentage number (e.g. 18 for 18%, not 0.18).
- If a unit isn't stated, infer a short common one from context (Nos, Ltr, Kg, Box, Pkt, Bundle, Set); use "" only if nothing can be inferred.
- For handwriting, make your best reasonable interpretation using common stationery/housekeeping/office-supply trade terms.
- Skip headers, titles, letterhead text, subtotals, terms, and anything that isn't a requested item.`;

function buildSheetSplitPrompt(headerLine, rowsText, rowCount) {
  return `You are helping untangle a messy spreadsheet column into three separate fields: item description, quantity, and unit.

Header row (for context only): ${headerLine}

Below are ${rowCount} data rows from the sheet, each prefixed with its row number. In some or all rows the item name, quantity, and unit may be combined in one or more cells (e.g. "A4 Paper - 5 reams", "Broom 10 pcs", "Bleach 5L").

${rowsText}

For EACH row above, in the exact same order, output the split item name, quantity, and unit.
Return ONLY valid JSON with no prose and no markdown fences, in this exact shape:
{
  "rows": [
    ["<item description or empty string>", <qty number or null>, "<unit or empty string>"]
  ]
}

Rules:
- "rows" MUST have EXACTLY ${rowCount} entries — one per input row, in the exact same order.
- If a row is blank or clearly not a requested item, output ["", null, ""].
- If a quantity is missing or truly unreadable, use null.
- If a unit isn't stated, infer a short common one from context (Nos, Ltr, Kg, Box, Pkt, Bundle, Set); use "" only if nothing can be inferred.
- Never merge multiple input rows into one output entry, and never split one input row into several.`;
}

function buildSheetExtractPrompt(headerLine, rowsText) {
  return `This is a raw dump of rows from a customer/supplier item request spreadsheet — the columns may be messy, merged, mislabeled, or inconsistent.

Header row (for context only): ${headerLine}

${rowsText}

Extract any buyer "Bill To" details (if present — ignore "A-Z Office Suppliers" itself) and every requested line item.
Return ONLY valid JSON with no prose and no markdown fences, in this exact shape:
{
  "bill_to": {
    "companyName": "",
    "address": "",
    "contactName": "",
    "mobile": "",
    "email": ""
  },
  "items": [
    ["<item description>", <qty number or null>, "<unit or empty string>", <rate number or null>, <gst percent number or null>]
  ]
}

Rules:
- Merge multi-cell details (name, size, material, spec, brand) for one item into a single description string.
- Skip header/title/blank/subtotal/total rows and anything that isn't a requested item.
- If a quantity, rate, or GST% is missing or truly unreadable, use null.
- For GST%, output the percentage number (e.g. 18 for 18%, not 0.18).
- If a unit isn't stated, infer a short common one from context (Nos, Ltr, Kg, Box, Pkt, Bundle, Set); use "" only if nothing can be inferred.`;
}

function sanitizeBillTo(raw) {
  if (!raw || typeof raw !== "object") {
    return { companyName: "", address: "", contactName: "", mobile: "", email: "" };
  }
  const clean = (v) => String(v ?? "").trim();
  const company = clean(raw.companyName || raw.company || raw.name);
  if (/^a[\s-]*z\s*office\s*suppliers?/i.test(company)) {
    return { companyName: "", address: "", contactName: "", mobile: "", email: "" };
  }
  return {
    companyName: company,
    address: clean(raw.address),
    contactName: clean(raw.contactName || raw.contact || raw.attention),
    mobile: clean(raw.mobile || raw.phone || raw.tel),
    email: clean(raw.email),
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: { message: "Method not allowed" } });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return res.status(503).json({
      error: {
        message: "GEMINI_API_KEY is not set on the server. Add it in Vercel Environment Variables.",
      },
    });
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const body = typeof req.body === "string" ? safeParseJson(req.body) : req.body;
  if (!body || typeof body !== "object") {
    return res.status(400).json({ error: { message: "Bad request body." } });
  }

  const kind = body.kind;
  const maxOutputTokens = Math.min(Number(body.max_tokens) || 4096, MAX_OUTPUT_TOKENS);

  try {
    if (kind === "pages") {
      const images = Array.isArray(body.images) ? body.images : [];
      if (images.length === 0) {
        return res.status(400).json({ error: { message: "No page images provided." } });
      }
      if (images.length > MAX_IMAGES_PER_REQUEST) {
        return res.status(400).json({
          error: { message: `Too many images in one request (max ${MAX_IMAGES_PER_REQUEST}).` },
        });
      }

      const parts = [{ text: PAGES_PROMPT }];
      for (const img of images) {
        const data = typeof img === "string" ? img : img?.data;
        const mimeType = typeof img === "object" && img?.mimeType ? img.mimeType : "image/jpeg";
        if (!data || typeof data !== "string") continue;
        parts.push({ inline_data: { mime_type: mimeType, data } });
      }

      if (parts.length < 2) {
        return res.status(400).json({ error: { message: "No valid image data provided." } });
      }

      const result = await fetchGeminiWithRetry({
        apiKey,
        model,
        payload: {
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens,
            responseMimeType: "application/json",
          },
        },
      });

      if (result.truncated) {
        return res.status(200).json({
          truncated: true,
          finishReason: result.finishReason,
          items: [],
          bill_to: sanitizeBillTo(null),
        });
      }

      const parsed = extractJsonFromText(result.text);
      if (!parsed) {
        return res.status(502).json({
          error: { message: "Couldn't parse Gemini's response as JSON." },
        });
      }

      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.items)
        ? parsed.items
        : null;

      if (!items) {
        return res.status(502).json({
          error: { message: "Unexpected response shape from Gemini." },
        });
      }

      return res.status(200).json({
        truncated: false,
        items,
        bill_to: sanitizeBillTo(Array.isArray(parsed) ? null : parsed.bill_to),
      });
    }

    if (kind === "sheet") {
      const mode = body.mode === "split" ? "split" : "extract";
      const headerLine = String(body.headerLine ?? "(no header text detected)").slice(0, 2000);
      const rowsText = String(body.rowsText ?? "");
      if (!rowsText.trim()) {
        return res.status(400).json({ error: { message: "No spreadsheet rows provided." } });
      }
      if (rowsText.length > MAX_SHEET_CHARS) {
        return res.status(400).json({
          error: { message: "Sheet text is too large for a single AI request." },
        });
      }

      const rowCount = Number(body.rowCount) || 0;
      const prompt =
        mode === "split"
          ? buildSheetSplitPrompt(headerLine, rowsText, rowCount)
          : buildSheetExtractPrompt(headerLine, rowsText);

      const result = await fetchGeminiWithRetry({
        apiKey,
        model,
        payload: {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens,
            responseMimeType: "application/json",
          },
        },
      });

      if (result.truncated) {
        return res.status(200).json({
          truncated: true,
          finishReason: result.finishReason,
          rows: [],
          items: [],
          bill_to: sanitizeBillTo(null),
        });
      }

      const parsed = extractJsonFromText(result.text);
      if (!parsed) {
        return res.status(502).json({
          error: { message: "Couldn't parse Gemini's response as JSON." },
        });
      }

      if (mode === "split") {
        const rows = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.rows)
          ? parsed.rows
          : null;
        if (!rows) {
          return res.status(502).json({
            error: { message: "Unexpected split response shape from Gemini." },
          });
        }
        return res.status(200).json({ truncated: false, rows });
      }

      const items = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.items)
        ? parsed.items
        : null;
      if (!items) {
        return res.status(502).json({
          error: { message: "Unexpected extract response shape from Gemini." },
        });
      }

      return res.status(200).json({
        truncated: false,
        items,
        bill_to: sanitizeBillTo(Array.isArray(parsed) ? null : parsed.bill_to),
      });
    }

    return res.status(400).json({
      error: { message: 'Invalid request kind. Expected "pages" or "sheet".' },
    });
  } catch (err) {
    const status =
      Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
        ? err.status
        : 502;
    return res.status(status).json({
      error: { message: err?.message || "Gemini request failed." },
    });
  }
}
