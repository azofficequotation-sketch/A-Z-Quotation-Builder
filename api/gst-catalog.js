// Vercel serverless function: manage master Stock Item GST% catalog (Neon Postgres).
// GET    /api/gst-catalog?summary=1         -> totalCount + breakdown by gst_rate slab
// GET    /api/gst-catalog?search=foo        -> search up to 100 matching items
// POST   /api/gst-catalog                   -> bulk upsert { rows: [{ productName, gstRate }] }
// DELETE /api/gst-catalog?id=123            -> delete single item
// DELETE /api/gst-catalog?all=true          -> clear entire GST catalog

import {
  ensureSchema,
  getSql,
  hasDatabaseUrl,
  normalizeKey,
  parseBody,
  sendDbNotConfigured,
} from "./_lib/db.js";

export const config = { maxDuration: 60 };

const MAX_ROWS_PER_REQUEST = 1000;

function toValidGst(raw) {
  if (raw === null || raw === undefined || raw === "") return 0;
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/%/g, "").trim());
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  if (n > 0 && n <= 1) return Math.round(n * 100 * 100) / 100;
  return Math.round(n * 100) / 100;
}

export default async function handler(req, res) {
  if (!hasDatabaseUrl()) {
    return sendDbNotConfigured(res);
  }

  try {
    const sql = getSql();
    await ensureSchema(sql);

    if (req.method === "GET") {
      const search = String(req.query?.search ?? "").trim();
      const summaryOnly = String(req.query?.summary ?? "") === "1";

      const slabRows = await sql`
        SELECT
          gst_rate::float AS rate,
          COUNT(*)::int AS cnt
        FROM product_gst
        GROUP BY gst_rate
        ORDER BY gst_rate ASC
      `;

      let totalCount = 0;
      const breakdown = slabRows.map((r) => {
        const count = Number(r.cnt) || 0;
        totalCount += count;
        return { gstRate: Number(r.rate), count };
      });

      if (summaryOnly) {
        return res.status(200).json({
          configured: true,
          totalCount,
          breakdown,
        });
      }

      let items;
      if (search) {
        const likePattern = `%${normalizeKey(search)}%`;
        items = await sql`
          SELECT id, product_name, gst_rate::float AS gst_rate, updated_at
          FROM product_gst
          WHERE product_name_norm LIKE ${likePattern}
          ORDER BY product_name ASC
          LIMIT 100
        `;
      } else {
        items = await sql`
          SELECT id, product_name, gst_rate::float AS gst_rate, updated_at
          FROM product_gst
          ORDER BY product_name ASC
          LIMIT 100
        `;
      }

      return res.status(200).json({
        configured: true,
        totalCount,
        breakdown,
        items: items.map((r) => ({
          id: r.id,
          productName: r.product_name,
          gstRate: Number(r.gst_rate),
          updatedAt: r.updated_at,
        })),
      });
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const rawRows = Array.isArray(body?.rows) ? body.rows : null;
      if (!rawRows || rawRows.length === 0) {
        return res.status(400).json({ error: { message: "No GST catalog rows provided." } });
      }
      if (rawRows.length > MAX_ROWS_PER_REQUEST) {
        return res.status(400).json({
          error: {
            message: `Too many rows in one request (max ${MAX_ROWS_PER_REQUEST}). Send batches of 500.`,
          },
        });
      }

      // Dedupe inside the batch; on conflict keep the higher GST%.
      const map = new Map();
      let skippedRows = 0;

      for (const r of rawRows) {
        const productName = String(r?.productName ?? "").trim();
        const productNorm = normalizeKey(productName);
        const gstRate = toValidGst(r?.gstRate);
        if (!productNorm || gstRate === null) {
          skippedRows++;
          continue;
        }
        const existing = map.get(productNorm);
        if (!existing || gstRate > existing.gstRate) {
          map.set(productNorm, {
            productName: existing ? (gstRate > existing.gstRate ? productName : existing.productName) : productName,
            productNorm,
            gstRate,
          });
        }
      }

      const entries = Array.from(map.values());
      if (entries.length === 0) {
        return res.status(200).json({
          configured: true,
          importedCount: 0,
          skippedRows,
        });
      }

      const pNames = entries.map((e) => e.productName);
      const pNorms = entries.map((e) => e.productNorm);
      const pRates = entries.map((e) => e.gstRate);

      await sql`
        INSERT INTO product_gst (product_name, product_name_norm, gst_rate, updated_at)
        SELECT u.product_name, u.product_name_norm, u.gst_rate, NOW()
        FROM UNNEST(
          ${pNames}::text[],
          ${pNorms}::text[],
          ${pRates}::numeric[]
        ) AS u(product_name, product_name_norm, gst_rate)
        ON CONFLICT (product_name_norm) DO UPDATE SET
          product_name = EXCLUDED.product_name,
          gst_rate = EXCLUDED.gst_rate,
          updated_at = NOW()
      `;

      return res.status(200).json({
        configured: true,
        importedCount: entries.length,
        skippedRows,
      });
    }

    if (req.method === "DELETE") {
      const clearAll = String(req.query?.all ?? "") === "true";
      if (clearAll) {
        await sql`DELETE FROM product_gst`;
        return res.status(200).json({ configured: true, cleared: true });
      }

      const body = parseBody(req);
      const rawId = req.query?.id ?? body?.id;
      const id = Number(rawId);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: { message: "Invalid GST item id." } });
      }

      const deleted = await sql`
        DELETE FROM product_gst
        WHERE id = ${id}
        RETURNING id, product_name
      `;
      if (deleted.length === 0) {
        return res.status(404).json({ error: { message: "GST item not found." } });
      }
      return res.status(200).json({ configured: true, deleted: deleted[0] });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: { message: "Method not allowed" } });
  } catch (err) {
    return res.status(err?.status || 500).json({
      error: { message: err?.message || "Failed to access GST catalog database." },
    });
  }
}
