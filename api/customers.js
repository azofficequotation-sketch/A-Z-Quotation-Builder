// Vercel serverless function: list, inspect, and delete saved customers (Neon Postgres).
// GET    /api/customers         -> list all saved customers with product counts
// GET    /api/customers?id=123  -> single customer details + purchased products
// DELETE /api/customers?id=123  -> delete customer and cascaded purchase history

import {
  ensureSchema,
  getSql,
  hasDatabaseUrl,
  parseBody,
  sendDbNotConfigured,
} from "./_lib/db.js";

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  if (!hasDatabaseUrl()) {
    return sendDbNotConfigured(res);
  }

  try {
    const sql = getSql();
    await ensureSchema(sql);

    if (req.method === "GET") {
      const idParam = req.query?.id;
      if (idParam != null && String(idParam).trim() !== "") {
        const id = Number(idParam);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: { message: "Invalid customer id." } });
        }

        const custRows = await sql`
          SELECT id, name, address, contact_name, mobile, email, gstin, created_at, updated_at
          FROM customers
          WHERE id = ${id}
          LIMIT 1
        `;
        if (custRows.length === 0) {
          return res.status(404).json({ error: { message: "Customer not found." } });
        }

        const products = await sql`
          SELECT
            id,
            product_name,
            last_rate,
            TO_CHAR(last_bill_date, 'YYYY-MM-DD') AS last_bill_date,
            last_uom,
            last_gst,
            updated_at
          FROM customer_purchases
          WHERE customer_id = ${id}
          ORDER BY product_name ASC
        `;

        const c = custRows[0];
        return res.status(200).json({
          configured: true,
          customer: {
            id: c.id,
            name: c.name,
            address: c.address || "",
            contactName: c.contact_name || "",
            mobile: c.mobile || "",
            email: c.email || "",
            gstin: c.gstin || "",
            createdAt: c.created_at,
            updatedAt: c.updated_at,
          },
          products: products.map((p) => ({
            id: p.id,
            productName: p.product_name,
            lastRate: p.last_rate != null ? Number(p.last_rate) : null,
            lastBillDate: p.last_bill_date || null,
            lastUom: p.last_uom || "",
            lastGst: p.last_gst != null ? Number(p.last_gst) : null,
            updatedAt: p.updated_at,
          })),
        });
      }

      const rows = await sql`
        SELECT
          c.id,
          c.name,
          c.address,
          c.contact_name,
          c.mobile,
          c.email,
          c.gstin,
          c.updated_at,
          COUNT(p.id)::int AS product_count,
          TO_CHAR(MAX(p.last_bill_date), 'YYYY-MM-DD') AS last_bill_date
        FROM customers c
        LEFT JOIN customer_purchases p ON p.customer_id = c.id
        GROUP BY c.id
        ORDER BY c.name ASC
      `;

      return res.status(200).json({
        configured: true,
        customers: rows.map((c) => ({
          id: c.id,
          name: c.name,
          address: c.address || "",
          contactName: c.contact_name || "",
          mobile: c.mobile || "",
          email: c.email || "",
          gstin: c.gstin || "",
          productCount: Number(c.product_count) || 0,
          lastBillDate: c.last_bill_date || null,
          updatedAt: c.updated_at,
        })),
      });
    }

    if (req.method === "DELETE") {
      const body = parseBody(req);
      const rawId = req.query?.id ?? body?.id;
      const id = Number(rawId);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: { message: "Invalid customer id." } });
      }

      const deleted = await sql`
        DELETE FROM customers
        WHERE id = ${id}
        RETURNING id, name
      `;
      if (deleted.length === 0) {
        return res.status(404).json({ error: { message: "Customer not found." } });
      }

      return res.status(200).json({
        configured: true,
        deleted: deleted[0],
      });
    }

    res.setHeader("Allow", "GET, DELETE");
    return res.status(405).json({ error: { message: "Method not allowed" } });
  } catch (err) {
    return res.status(err?.status || 500).json({
      error: { message: err?.message || "Failed to access customers database." },
    });
  }
}
