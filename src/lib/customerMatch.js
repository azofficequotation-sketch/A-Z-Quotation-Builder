// Customer auto-detection & ranked search helpers for Step 3.
// Keeps matching conservative and transparent:
// 1. Email or mobile (last 10 digits) exact match
// 2. Exact normalized customer name match
// 3. Core name match (strips legal suffixes ONLY — never strips words like technologies/services)
// 4. Unambiguous whole-word match (ignoring generic words, dates, cell refs, and A-Z Office Suppliers itself)
// When multiple branches/customers match a clue, returns { status: "ambiguous", clue, candidates }
// instead of guessing.

const LEGAL_SUFFIX_WORDS = new Set([
  "pvt",
  "private",
  "ltd",
  "limited",
  "llp",
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "co",
  "company",
  "llc",
  "plc",
  "ms",
  "m",
  "s",
]);

// Generic words that must never trigger a solo whole-word customer match.
const GENERIC_WORDS = new Set([
  "the", "and", "for", "with", "from", "this", "that", "your", "our", "all",
  "quotation", "quote", "estimate", "inquiry", "enquiry", "requirement", "request",
  "requisition", "order", "purchase", "indent", "list", "items", "item", "material",
  "materials", "products", "product", "goods", "supply", "supplies", "supplier",
  "suppliers", "stationery", "housekeeping", "office", "pantry", "cleaning", "general",
  "sheet", "page", "copy", "file", "book", "bill", "invoice", "tax", "gst", "total",
  "amount", "rate", "price", "qty", "quantity", "unit", "uom", "date", "dated",
  "name", "address", "mobile", "phone", "tel", "email", "contact", "dear", "sir",
  "madam", "chennai", "tamil", "nadu", "india", "bangalore", "bengaluru", "mumbai",
  "delhi", "hyderabad", "pune", "kolkata", "road", "street", "floor", "nagar",
  "colony", "building", "complex", "block", "tower", "phase", "sector", "main",
  "new", "old", "east", "west", "north", "south", "branch", "unit", "head",
  "technologies", "technology", "services", "service", "solutions", "solution",
  "enterprises", "enterprise", "industries", "industry", "infra", "systems",
  "system", "traders", "trading", "exports", "imports", "works", "associates",
  "group", "holdings", "india", "international", "global", "national", "center",
  "centre", "hospital", "college", "school", "university", "bank", "hotel",
  "store", "stores", "mart", "bazaar", "agency", "agencies", "builders",
  "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "sept", "oct",
  "nov", "dec", "january", "february", "march", "april", "june", "july", "august",
  "september", "october", "november", "december",
  "xlsx", "xls", "pdf", "jpg", "jpeg", "png", "webp", "csv",
  "az", "a", "z",
]);

const OWN_COMPANY_RE = /\ba[\s\-]*z\s+office\s+suppliers?\b/gi;
const CELL_REF_RE = /^[a-z]{1,3}\d{1,4}$/i;
const DATE_LIKE_RE = /^(?:\d{1,4}[/\-.]\d{1,2}[/\-.]\d{1,4}|\d{4,})$/;

export function normalizeName(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strips legal entity suffixes ONLY (e.g. "Pvt Ltd", "LLP", "M/s", "Inc").
 * Deliberately preserves meaningful nouns like "technologies", "services", "solutions", etc.
 */
export function coreCompanyName(s) {
  const cleaned = String(s ?? "")
    .replace(/^\s*m\s*\/\s*s\.?\s+/i, "")
    .replace(/^\s*to\s*[:\-]\s*/i, "");
  const tokens = normalizeName(cleaned)
    .split(" ")
    .filter(Boolean);
  const kept = tokens.filter((t) => !LEGAL_SUFFIX_WORDS.has(t));
  return kept.join(" ").trim();
}

export function extractEmails(text) {
  const matches = String(text ?? "").match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
  return matches ? matches.map((m) => m.toLowerCase()) : [];
}

export function normalizeMobile(raw) {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "";
}

export function extractMobiles(text) {
  const raw = String(text ?? "");
  const candidates = raw.match(/(?:\+?91[\s\-]?)?[6-9]\d{4}[\s\-]?\d{5}|\b\d{10,12}\b/g) || [];
  const out = new Set();
  for (const c of candidates) {
    const m = normalizeMobile(c);
    if (m) out.add(m);
  }
  return Array.from(out);
}

function stripOwnCompany(text) {
  return String(text ?? "").replace(OWN_COMPANY_RE, " ");
}

function isIgnorableToken(token) {
  if (!token || token.length < 3) return true;
  if (GENERIC_WORDS.has(token)) return true;
  if (CELL_REF_RE.test(token)) return true;
  if (DATE_LIKE_RE.test(token)) return true;
  if (/^\d+$/.test(token)) return true;
  return false;
}

/**
 * Extracts likely buyer clue text from an Excel sheet's top rows (before headerRow).
 */
export function extractExcelBillToClues(aoa, headerRow, sourceFileName, sheetName) {
  const topLines = [];
  const limit = Math.min(Math.max(headerRow, 0), 15, aoa?.length || 0);
  for (let r = 0; r < limit; r++) {
    const row = aoa[r] || [];
    const text = row
      .map((c) => String(c ?? "").trim())
      .filter(Boolean)
      .join(" ");
    if (text && !/^a[\s\-]*z\s+office\s+suppliers?/i.test(text)) {
      topLines.push(text);
    }
  }
  const cleanFile = String(sourceFileName ?? "")
    .replace(/\.[^/.]+$/, "")
    .replace(/[_\-]+/g, " ")
    .trim();
  const cleanSheet = String(sheetName ?? "")
    .replace(/[_\-]+/g, " ")
    .trim();

  const joinedTop = topLines.join("\n");
  const joinedAll = [joinedTop, cleanFile, cleanSheet].filter(Boolean).join("\n");

  // Try to pull a clean company clue line (after "To:", "Bill To:", "Customer:", "Party:", or filename)
  let clue = "";
  for (const line of topLines) {
    const m = line.match(/(?:bill\s*to|customer|client|party|company|m\/s|to)\s*[:\-]\s*(.+)/i);
    if (m && m[1].trim().length >= 3) {
      clue = m[1].trim();
      break;
    }
  }
  if (!clue && topLines.length > 0) {
    const meaningful = topLines.find((l) => {
      const n = normalizeName(l);
      return n.length >= 4 && !/^(quotation|quote|estimate|date|sl|sno|s\s*no|subject|sub)\b/.test(n);
    });
    if (meaningful) clue = meaningful;
  }
  if (!clue) {
    clue = cleanFile || cleanSheet;
  }

  return {
    companyName: "",
    mobile: extractMobiles(joinedTop)[0] || "",
    email: extractEmails(joinedTop)[0] || "",
    allText: stripOwnCompany(joinedAll),
    clue: stripOwnCompany(clue).replace(/\s+/g, " ").trim().slice(0, 80),
  };
}

/**
 * Checks saved customers against extracted buyer clues (from Excel, PDF, or Image).
 * Returns:
 * - { status: "matched", customer, reason }
 * - { status: "ambiguous", clue, candidates }
 * - { status: "none", clue }
 */
export function autoDetectCustomer(customers, { billTo = null, sourceFileName = "", sheetName = "", allText = "", clue = "" } = {}) {
  if (!Array.isArray(customers) || customers.length === 0) {
    return { status: "none", clue: "" };
  }

  const cleanFile = String(sourceFileName ?? "").replace(/\.[^/.]+$/, "").replace(/[_\-]+/g, " ").trim();
  const cleanSheet = String(sheetName ?? "").replace(/[_\-]+/g, " ").trim();

  const bCompany = stripOwnCompany(billTo?.companyName || "").trim();
  const bEmail = String(billTo?.email || "").trim().toLowerCase();
  const bMobile = normalizeMobile(billTo?.mobile || "");
  const combinedRaw = stripOwnCompany(
    [bCompany, billTo?.address, billTo?.contactName, bEmail, billTo?.mobile, allText, cleanFile, cleanSheet]
      .filter(Boolean)
      .join(" \n ")
  );

  const fallbackClue = stripOwnCompany(bCompany || clue || cleanFile || cleanSheet)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  // 1. Email match
  const emails = new Set([
    ...(bEmail ? [bEmail] : []),
    ...extractEmails(combinedRaw),
  ]);
  if (emails.size > 0) {
    const hits = customers.filter((c) => c.email && emails.has(c.email.trim().toLowerCase()));
    if (hits.length === 1) return { status: "matched", customer: hits[0], reason: "email" };
    if (hits.length > 1) return { status: "ambiguous", clue: Array.from(emails)[0], candidates: hits };
  }

  // 2. Mobile match (last 10 digits)
  const mobiles = new Set([
    ...(bMobile ? [bMobile] : []),
    ...extractMobiles(combinedRaw),
  ]);
  if (mobiles.size > 0) {
    const hits = customers.filter((c) => {
      const cm = normalizeMobile(c.mobile);
      return cm && mobiles.has(cm);
    });
    if (hits.length === 1) return { status: "matched", customer: hits[0], reason: "mobile" };
    if (hits.length > 1) return { status: "ambiguous", clue: fallbackClue || Array.from(mobiles)[0], candidates: hits };
  }

  // Build candidate clue strings to test (ordered from highest confidence to lowest).
  const candidateStrings = [bCompany, clue, cleanFile, cleanSheet]
    .map((s) => stripOwnCompany(s).trim())
    .filter((s) => s.length >= 3);

  // 3. Exact normalized name match
  for (const str of candidateStrings) {
    const norm = normalizeName(str);
    if (!norm) continue;
    const hits = customers.filter((c) => normalizeName(c.name) === norm);
    if (hits.length === 1) return { status: "matched", customer: hits[0], reason: "exact name" };
    if (hits.length > 1) return { status: "ambiguous", clue: str, candidates: hits };
  }

  // Also check if any full normalized customer name appears as a whole phrase inside combinedRaw.
  const combinedNorm = ` ${normalizeName(combinedRaw)} `;
  if (combinedNorm.trim().length >= 3) {
    const phraseHits = customers.filter((c) => {
      const cn = normalizeName(c.name);
      return cn.length >= 4 && combinedNorm.includes(` ${cn} `);
    });
    if (phraseHits.length === 1) {
      return { status: "matched", customer: phraseHits[0], reason: "exact name" };
    }
    if (phraseHits.length > 1) {
      // Check if one is strictly longer (more specific branch name) than all others and contains them.
      const sorted = [...phraseHits].sort((a, b) => normalizeName(b.name).length - normalizeName(a.name).length);
      const topNorm = normalizeName(sorted[0].name);
      const allPrefixesOfTop = sorted.slice(1).every((c) => topNorm.includes(normalizeName(c.name)));
      if (allPrefixesOfTop && topNorm.length > normalizeName(sorted[1].name).length) {
        return { status: "matched", customer: sorted[0], reason: "exact name" };
      }
      return { status: "ambiguous", clue: fallbackClue, candidates: phraseHits };
    }
  }

  // 4. Core name match (legal suffixes stripped ONLY — preserves technologies/services/etc.)
  for (const str of candidateStrings) {
    const cCore = coreCompanyName(str);
    if (cCore.length < 3) continue;
    const hits = customers.filter((c) => coreCompanyName(c.name) === cCore);
    if (hits.length === 1) return { status: "matched", customer: hits[0], reason: "company name" };
    if (hits.length > 1) return { status: "ambiguous", clue: str, candidates: hits };
  }

  // Check if any customer's core name appears as a whole phrase in combinedRaw (e.g. multiple branches).
  const corePhraseHits = customers.filter((c) => {
    const core = coreCompanyName(c.name);
    if (core.length < 4) return false;
    const tokens = core.split(" ").filter((t) => !isIgnorableToken(t));
    if (tokens.length === 0) return false;
    return combinedNorm.includes(` ${core} `);
  });
  if (corePhraseHits.length === 1) {
    return { status: "matched", customer: corePhraseHits[0], reason: "company name" };
  }
  if (corePhraseHits.length > 1) {
    return { status: "ambiguous", clue: fallbackClue, candidates: corePhraseHits };
  }

  // 5. Unambiguous whole-word match (ignoring generic words, dates, cell refs, and A-Z itself)
  const clueTokens = Array.from(
    new Set(
      normalizeName(candidateStrings.join(" "))
        .split(" ")
        .filter((t) => !isIgnorableToken(t))
    )
  );

  for (const token of clueTokens) {
    if (token.length < 4) continue;
    const hits = customers.filter((c) => {
      const custTokens = coreCompanyName(c.name)
        .split(" ")
        .filter((t) => !isIgnorableToken(t));
      return custTokens.includes(token);
    });
    if (hits.length === 1) {
      return { status: "matched", customer: hits[0], reason: `keyword "${token}"` };
    }
    if (hits.length > 1) {
      // Never guess when multiple branches share the keyword — pre-fill search with the clue.
      return { status: "ambiguous", clue: fallbackClue || token, candidates: hits };
    }
  }

  return { status: "none", clue: "" };
}

/**
 * Ranked instant search for the searchable customer picker.
 */
export function rankCustomers(customers, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return customers;

  const qNorm = normalizeName(q);
  const qDigits = q.replace(/\D/g, "");
  const qTokens = qNorm.split(" ").filter(Boolean);

  const scored = [];
  for (const c of customers) {
    const nameLower = (c.name || "").toLowerCase();
    const nameNorm = normalizeName(c.name);
    const mobileDigits = (c.mobile || "").replace(/\D/g, "");
    const emailLower = (c.email || "").toLowerCase();

    let score = 0;
    if (nameLower === q || nameNorm === qNorm) score = 1000;
    else if (nameLower.startsWith(q) || nameNorm.startsWith(qNorm)) score = 700;
    else if (qDigits.length >= 4 && mobileDigits.includes(qDigits)) score = 600;
    else if (emailLower && emailLower.includes(q)) score = 550;
    else if (nameNorm.includes(qNorm)) score = 400;
    else if (qTokens.length > 0 && qTokens.every((t) => nameNorm.includes(t) || emailLower.includes(t) || mobileDigits.includes(t))) {
      score = 250;
    }

    if (score > 0) {
      scored.push({ customer: c, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.customer.name.localeCompare(b.customer.name));
  return scored.map((s) => s.customer);
}
