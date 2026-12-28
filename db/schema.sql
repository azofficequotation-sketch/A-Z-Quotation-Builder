-- Schema for A-Z Office Suppliers Quotation Builder (Neon Postgres)
-- Safe to run multiple times (idempotent).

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
);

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
);

-- Ensure older tables created before last_bill_date was introduced stay compatible.
ALTER TABLE customer_purchases
  ADD COLUMN IF NOT EXISTS last_bill_date DATE;

CREATE INDEX IF NOT EXISTS idx_customer_purchases_customer_id
  ON customer_purchases (customer_id);

CREATE INDEX IF NOT EXISTS idx_customers_name_norm
  ON customers (name_norm);

CREATE TABLE IF NOT EXISTS product_gst (
  id SERIAL PRIMARY KEY,
  product_name TEXT NOT NULL,
  product_name_norm TEXT NOT NULL UNIQUE,
  gst_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_gst_name_norm
  ON product_gst (product_name_norm);
