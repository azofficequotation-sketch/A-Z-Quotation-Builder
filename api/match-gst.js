// Vercel serverless function: matches quotation item names against A-Z's master
// Stock Item GST% catalog (`product_gst`) using exact matching + Gemini AI fallback.
// Uses GEMINI_API_KEY_2 (optional override: GEMINI_MATCH_MODEL, default: gemini-3.5-flash-lite).
//
// Guarantees:
// - Exact (case/spacing-insensitive) matches resolve immediately with zero AI tokens.
// - AI matches return integer indices into the pre-filtered DB candidate list so Gemini
//   can never invent names or hallucinate GST rates.
// - Caches the indexed catalog per warm instance, invalidated automatically whenever
//   row count or MAX(updated_at) changes.

import {
  ensureSchema,
  getSql,
  hasDatabaseUrl,
  normalizeKey,
  parseBody,
  sendDbNotConfigured,
} from "./_lib/db.js";
import {
  DEFAULT_GEMINI_MATCH_MODEL,
  extractJsonFromText,
  fetchGeminiWithRetry,
} from "./_lib/gemini.js";

export const config = { maxDuration: 60 };

const PREFILTER_THRESHOLD = 200;
const MAX_CANDIDATES = 180;
const AI_BATCH_SIZE = 40;

const STOPWORDS = new Set([
  "a", "an", "the", "of", "for", "and", "or", "with", "in", "to", "by", "on", "no", "nos",
]);

function tokenize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

function charBigrams(text) {
  const s = String(text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const set = new Set();
  if (s.length < 2) {
    if (s) set.add(s);
    return set;
  }
  for (let i = 0; i < s.length - 1; i++) {
    set.add(s.slice(i, i + 2));
  }
  return set;
}

function bigramDice(aSet, bSet) {
  if (!aSet.size || !bSet.size) return 0;
  let shared = 0;
  for (const bg of aSet) {
    if (bSet.has(bg)) shared++;
  }
  return (2 * shared) / (aSet.size + bSet.size);
}

function scoreCandidate(queryTokens, queryBigrams, candTokens, candTokenSet, candBigrams) {
  let exactTokens = 0;
  let prefixTokens = 0;

  for (const qt of queryTokens) {
    if (candTokenSet.has(qt)) {
      exactTokens++;
      continue;
    }
    if (qt.length >= 3) {
      const hasPrefix = candTokens.some(
        (ct) => ct.length >= 3 && (ct.startsWith(qt) || qt.startsWith(ct))
      );
      if (hasPrefix) prefixTokens++;
    }
  }

  const denom = Math.max(1, Math.min(queryTokens.length, candTokens.length || 1));
  const overlapScore = (exactTokens * 1.0 + prefixTokens * 0.6) / denom;
  const diceScore = bigramDice(queryBigrams, candBigrams);
  return overlapScore * 0.65 + diceScore * 0.35;
}

function prefilterCandidates(batchItems, indexedCatalog) {
  if (indexedCatalog.length <= PREFILTER_THRESHOLD) {
    return indexedCatalog;
  }

  const maxScoreByDbIndex = new Map();
  const perQueryPicked = new Set();
  const topPerQuery = Math.max(6, Math.floor(MAX_CANDIDATES / Math.max(1, batchItems.length)));

  for (const item of batchItems) {
    const qTokens = tokenize(item.name);
    const qBigrams = charBigrams(item.name);
    const scored = [];

    for (const entry of indexedCatalog) {
      const score = scoreCandidate(
        qTokens,
        qBigrams,
        entry.tokens,
        entry.tokenSet,
        entry.bigrams
      );
      if (score > 0.12) {
        scored.push({ dbIndex: entry.dbIndex, score });
        const prev = maxScoreByDbIndex.get(entry.dbIndex) || 0;
        if (score > prev) maxScoreByDbIndex.set(entry.dbIndex, score);
      }
    }

    scored.sort((a, b) => b.score - a.score);
    for (let i = 0; i < Math.min(topPerQuery, scored.length); i++) {
      perQueryPicked.add(scored[i].dbIndex);
    }
  }

  const orderedIndices = Array.from(maxScoreByDbIndex.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([idx]) => idx);

  const chosen = new Set();
  for (const idx of perQueryPicked) {
    if (chosen.size >= MAX_CANDIDATES) break;
    chosen.add(idx);
  }
  for (const idx of orderedIndices) {
    if (chosen.size >= MAX_CANDIDATES) break;
    chosen.add(idx);
  }

  if (chosen.size === 0) return [];
  return indexedCatalog.filter((entry) => chosen.has(entry.dbIndex));
}

function buildGstPrompt(batchItems, candidates) {
  const catalogLines = candidates
    .map((c, localIdx) => `${localIdx}: ${c.row.product_name} (${c.row.gstRate}%)`)
    .join("\n");

  const queryLines = batchItems
    .map((it) => `${it.index}: ${it.name}`)
    .join("\n");

  return `You are matching office/housekeeping/stationery quotation item names to the closest equivalent product in a GST% master catalog so we can apply the correct GST tax slab.

GST MASTER CATALOG (format: "<catalog_id>: <exact product name> (<gst>%)"):
${catalogLines}

ITEMS TO LOOK UP (format: "<item_id>: <item name>"):
${queryLines}

For each item, pick the single <catalog_id> representing the SAME product type and GST category (even if brand, pack size, minor spelling, or word order differs slightly — e.g., "A4 copier paper" matches "A/4 Jk Copier Paper 75 Gsm", "Nataraj pencil" matches "Natraj Pencil").
Do NOT force a match if the product category itself is different or genuinely ambiguous between different GST slabs.

Return ONLY valid JSON with no prose and no markdown fences:
{
  "matches": [
    [<item_id>, <catalog_id or null>]
  ]
}

Rules:
- Include one entry for every <item_id>.
- Return ONLY integer IDs from the lists above, never product name strings or GST numbers.
- If unsure or no true equivalent exists, return null for <catalog_id>.`;
}

// Per-instance cache keyed by (count, max updated_at) to avoid re-reading 11k rows every call.
let catalogCache = { key: "", exactMap: null, indexedCatalog: [] };

async function loadCatalog(sql) {
  const metaRows = await sql`
    SELECT COUNT(*)::int AS cnt, COALESCE(MAX(updated_at)::text, '') AS max_ts
    FROM product_gst
  `;
  const count = Number(metaRows[0]?.cnt) || 0;
  const maxTs = String(metaRows[0]?.max_ts || "");
  const key = `${count}:${maxTs}`;

  if (catalogCache.key === key && catalogCache.exactMap) {
    return catalogCache;
  }

  if (count === 0) {
    catalogCache = { key, exactMap: new Map(), indexedCatalog: [] };
    return catalogCache;
  }

  const dbRows = await sql`
    SELECT product_name, product_name_norm, gst_rate::float AS gst_rate
    FROM product_gst
    ORDER BY product_name ASC
  `;

  const exactMap = new Map();
  const indexedCatalog = dbRows.map((row, dbIndex) => {
    const cleanRow = {
      product_name: row.product_name,
      product_name_norm: row.product_name_norm || normalizeKey(row.product_name),
      gstRate: Number(row.gst_rate),
    };
    if (!exactMap.has(cleanRow.product_name_norm)) {
      exactMap.set(cleanRow.product_name_norm, cleanRow);
    }
    const tokens = tokenize(cleanRow.product_name);
    return {
      dbIndex,
      row: cleanRow,
      tokens,
      tokenSet: new Set(tokens),
      bigrams: charBigrams(cleanRow.product_name),
    };
  });

  catalogCache = { key, exactMap, indexedCatalog };
  return catalogCache;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: { message: "Method not allowed" } });
  }

  if (!hasDatabaseUrl()) {
    return sendDbNotConfigured(res);
  }

  const body = parseBody(req);
  const rawItems = Array.isArray(body?.items) ? body.items : null;
  if (!rawItems) {
    return res.status(400).json({ error: { message: "items array is required." } });
  }

  const cleanItems = rawItems
    .map((it, idx) => ({
      index: Number.isInteger(it?.index) ? it.index : idx,
      name: String(it?.name ?? "").trim(),
    }))
    .filter((it) => it.name !== "");

  if (cleanItems.length === 0) {
    return res.status(200).json({
      configured: true,
      aiConfigured: Boolean(process.env.GEMINI_API_KEY_2?.trim()),
      matches: [],
      exactCount: 0,
      aiCount: 0,
      catalogSize: 0,
    });
  }

  try {
    const sql = getSql();
    await ensureSchema(sql);

    const { exactMap, indexedCatalog } = await loadCatalog(sql);
    if (indexedCatalog.length === 0) {
      return res.status(200).json({
        configured: true,
        aiConfigured: Boolean(process.env.GEMINI_API_KEY_2?.trim()),
        matches: [],
        exactCount: 0,
        aiCount: 0,
        catalogSize: 0,
      });
    }

    const matches = [];
    const unmatched = [];
    let exactCount = 0;

    for (const it of cleanItems) {
      const hit = exactMap.get(normalizeKey(it.name));
      if (hit) {
        exactCount++;
        matches.push({
          index: it.index,
          matchedName: hit.product_name,
          gstRate: hit.gstRate,
          method: "exact",
        });
      } else {
        unmatched.push(it);
      }
    }

    const apiKey2 = process.env.GEMINI_API_KEY_2?.trim();
    if (!apiKey2 || unmatched.length === 0) {
      return res.status(200).json({
        configured: true,
        aiConfigured: Boolean(apiKey2),
        notice:
          !apiKey2 && unmatched.length > 0
            ? "GEMINI_API_KEY_2 is not set; only exact GST% matches were applied."
            : undefined,
        matches,
        exactCount,
        aiCount: 0,
        catalogSize: indexedCatalog.length,
      });
    }

    const model = process.env.GEMINI_MATCH_MODEL?.trim() || DEFAULT_GEMINI_MATCH_MODEL;
    let aiCount = 0;

    for (let i = 0; i < unmatched.length; i += AI_BATCH_SIZE) {
      const batch = unmatched.slice(i, i + AI_BATCH_SIZE);
      const candidates = prefilterCandidates(batch, indexedCatalog);
      if (candidates.length === 0) continue;

      const validItemIndices = new Set(batch.map((b) => b.index));
      const prompt = buildGstPrompt(batch, candidates);
      const result = await fetchGeminiWithRetry({
        apiKey: apiKey2,
        model,
        payload: {
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 4096,
            responseMimeType: "application/json",
          },
        },
      });

      const parsed = extractJsonFromText(result.text);
      const pairs = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.matches)
        ? parsed.matches
        : [];

      const seenItemIdx = new Set();
      for (const pair of pairs) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const itemIdx = Number(pair[0]);
        const localCandIdx = pair[1];
        if (!Number.isInteger(itemIdx) || !validItemIndices.has(itemIdx)) continue;
        if (seenItemIdx.has(itemIdx)) continue;
        if (localCandIdx === null || localCandIdx === undefined) continue;

        const candNum = Number(localCandIdx);
        if (!Number.isInteger(candNum) || candNum < 0 || candNum >= candidates.length) {
          continue;
        }

        const hit = candidates[candNum].row;
        seenItemIdx.add(itemIdx);
        aiCount++;
        matches.push({
          index: itemIdx,
          matchedName: hit.product_name,
          gstRate: hit.gstRate,
          method: "ai",
        });
      }
    }

    return res.status(200).json({
      configured: true,
      aiConfigured: true,
      matches,
      exactCount,
      aiCount,
      catalogSize: indexedCatalog.length,
    });
  } catch (err) {
    const status =
      Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
        ? err.status
        : 500;
    return res.status(status).json({
      error: { message: err?.message || "GST matching failed." },
    });
  }
}
