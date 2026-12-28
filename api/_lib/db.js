// Shared Neon Postgres connection + idempotent schema bootstrap.
// Keep A-Z Office Suppliers on its own separate Neon database via DATABASE_URL.

import { neon } from "@neondatabase/serverless";

export function hasDatabaseUrl() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
}

export function getSql() {
  if (!hasDatabaseUrl()) {
    const err = new Error(
      "DATABASE_URL is not configured yet. See NEON_SETUP.md to connect A-Z's Neon Postgres database."
    );
    err.status = 503;
    err.code = "DB_NOT_CONFIGURED";
    throw err;
  }
  return neon(process.env.DATABASE_URL.trim());
}

export function sendDbNotConfigured(res) {
  return res.status(503).json({
    configured: false,
    error: {
      message:
        "DATABASE_URL is not configured yet. Add A-Z's Neon Postgres connection string in Vercel (see NEON_SETUP.md).",
    },
  });
}

let schemaPromise = null;

/**
 * Ensures the customers and customer_purchases tables exist and stay up to date.
 * Caches the promise per warm serverless instance and resets it on failure so retries work.
 */
export async function ensureSchema(sql) {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS customers (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          name_norm TEXT NOT NULL UNIQUE,
          address TEXT NOT NULL DEFAULT '',
          contact_name TEXT NOT NULL DEFAULT '',
          mobile TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL DEFAULT '',
          gstin TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS customer_purchases (
          id SERIAL PRIMARY KEY,
          customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
          product_name TEXT NOT NULL,
          product_name_norm TEXT NOT NULL,
          last_rate NUMERIC(14, 2),
          last_bill_date DATE,
          last_uom TEXT NOT NULL DEFAULT '',
          last_gst NUMERIC(6, 2),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (customer_id, product_name_norm)
        )
      `;

      await sql`
        ALTER TABLE customer_purchases
        ADD COLUMN IF NOT EXISTS last_bill_date DATE
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_customer_purchases_customer_id
        ON customer_purchases (customer_id)
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_customers_name_norm
        ON customers (name_norm)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS product_gst (
          id SERIAL PRIMARY KEY,
          product_name TEXT NOT NULL,
          product_name_norm TEXT NOT NULL UNIQUE,
          gst_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      await sql`
        CREATE INDEX IF NOT EXISTS idx_product_gst_name_norm
        ON product_gst (product_name_norm)
      `;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  return schemaPromise;
}

export function normalizeKey(str) {
  return String(str ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function parseIsoDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function parseBody(req) {
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return req.body && typeof req.body === "object" ? req.body : null;
}
