// Vercel serverless function: chunked bulk upsert of customer purchase history.
// Date-safe rule: older invoice dates never overwrite newer invoice rates,
// and undated rows never overwrite dated rows.
// Regular invoice rows are prioritized over Credit Notes (CN/...) inside a batch.

import {
  ensureSchema,
  getSql,
  hasDatabaseUrl,
  normalizeKey,
  parseBody,
  parseIsoDate,
  sendDbNotConfigured,
} from "./_lib/db.js";

export const config = { maxDuration: 60 };

const MAX_ROWS_PER_REQUEST = 1000;

function toNullableNumber(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const s = String(raw)
    .replace(/₹|\brs\.?\b|\binr\b|,/gi, "")
    .replace(/[^0-9.-]/g, "")
    .trim();
  if (!s || s === "-" || s === "." || s === "-.") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function shouldReplaceEntry(existing, incoming) {
  if (!existing) return true;
  // Always prioritize regular invoice rows over Credit Notes.
  if (existing.isCreditNote && !incoming.isCreditNote) return true;
  if (!existing.isCreditNote && incoming.isCreditNote) return false;

  // Same document type: compare bill dates safely.
  if (incoming.billDate && !existing.billDate) return true;
  if (!incoming.billDate && existing.billDate) return false;
  if (incoming.billDate && existing.billDate) {
    if (incoming.billDate > existing.billDate) return true;
    if (incoming.billDate < existing.billDate) return false;
  }

  // Same date (or both undated): prefer the row that carries a rate.
  if (incoming.rate != null && existing.rate == null) return true;
  return incoming.rate != null;
}

function mergeTextField(existingVal, incomingVal) {
  return existingVal || incomingVal || "";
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
  const rawRows = Array.isArray(body?.rows) ? body.rows : null;
  if (!rawRows || rawRows.length === 0) {
    return res.status(400).json({ error: { message: "No purchase history rows provided." } });
  }
  if (rawRows.length > MAX_ROWS_PER_REQUEST) {
    return res.status(400).json({
      error: {
        message: `Too many rows in one request (max ${MAX_ROWS_PER_REQUEST}). Send batches of 500.`,
      },
    });
  }

  try {
    const sql = getSql();
    await ensureSchema(sql);

    // 1. Dedupe customers and (customer, product) entries inside the batch.
    const customerMap = new Map();
    const purchaseMap = new Map();
    let skippedRows = 0;

    for (const r of rawRows) {
      const customerName = String(r?.customerName ?? "").trim();
      const productName = String(r?.productName ?? "").trim();
      const customerNorm = normalizeKey(customerName);
      const productNorm = normalizeKey(productName);

      if (!customerNorm || !productNorm) {
        skippedRows++;
        continue;
      }

      const existingCust = customerMap.get(customerNorm);
      const custInfo = {
        name: existingCust?.name || customerName,
        nameNorm: customerNorm,
        address: mergeTextField(existingCust?.address, String(r?.address ?? "").trim()),
        contactName: mergeTextField(
          existingCust?.contactName,
          String(r?.contactName ?? "").trim()
        ),
        mobile: mergeTextField(existingCust?.mobile, String(r?.mobile ?? "").trim()),
        email: mergeTextField(existingCust?.email, String(r?.email ?? "").trim()),
        gstin: mergeTextField(existingCust?.gstin, String(r?.gstin ?? "").trim()),
      };
      customerMap.set(customerNorm, custInfo);

      const rateVal = toNullableNumber(r?.rate);
      const gstVal = toNullableNumber(r?.gst);
      const normGst =
        gstVal == null ? null : gstVal > 0 && gstVal <= 1 ? gstVal * 100 : gstVal;

      const candidate = {
        customerNorm,
        productName,
        productNorm,
        rate: rateVal != null && rateVal >= 0 ? Math.round(rateVal * 100) / 100 : null,
        billDate: parseIsoDate(r?.billDate),
        uom: String(r?.uom ?? "").trim(),
        gst: normGst != null && normGst >= 0 && normGst <= 100 ? Math.round(normGst * 100) / 100 : null,
        isCreditNote: Boolean(r?.isCreditNote),
      };

      const key = `${customerNorm}\u0000${productNorm}`;
      const existingPurchase = purchaseMap.get(key);
      if (shouldReplaceEntry(existingPurchase, candidate)) {
        // Carry over non-blank metadata if replacing with a row missing uom/gst.
        purchaseMap.set(key, {
          ...candidate,
          uom: candidate.uom || existingPurchase?.uom || "",
          gst: candidate.gst != null ? candidate.gst : existingPurchase?.gst ?? null,
        });
      }
    }

    const customers = Array.from(customerMap.values());
    const purchases = Array.from(purchaseMap.values());

    if (customers.length === 0 || purchases.length === 0) {
      return res.status(200).json({
        configured: true,
        importedCustomers: 0,
        importedProducts: 0,
        skippedRows,
      });
    }

    // 2. Bulk upsert customers in a single round-trip.
    const cNames = customers.map((c) => c.name);
    const cNorms = customers.map((c) => c.nameNorm);
    const cAddrs = customers.map((c) => c.address);
    const cContacts = customers.map((c) => c.contactName);
    const cMobiles = customers.map((c) => c.mobile);
    const cEmails = customers.map((c) => c.email);
    const cGstins = customers.map((c) => c.gstin);

    const upsertedCustomers = await sql`
      INSERT INTO customers (name, name_norm, address, contact_name, mobile, email, gstin, updated_at)
      SELECT
        u.name,
        u.name_norm,
        u.address,
        u.contact_name,
        u.mobile,
        u.email,
        u.gstin,
        NOW()
      FROM UNNEST(
        ${cNames}::text[],
        ${cNorms}::text[],
        ${cAddrs}::text[],
        ${cContacts}::text[],
        ${cMobiles}::text[],
        ${cEmails}::text[],
        ${cGstins}::text[]
      ) AS u(name, name_norm, address, contact_name, mobile, email, gstin)
      ON CONFLICT (name_norm) DO UPDATE SET
        address = CASE WHEN EXCLUDED.address <> '' THEN EXCLUDED.address ELSE customers.address END,
        contact_name = CASE WHEN EXCLUDED.contact_name <> '' THEN EXCLUDED.contact_name ELSE customers.contact_name END,
        mobile = CASE WHEN EXCLUDED.mobile <> '' THEN EXCLUDED.mobile ELSE customers.mobile END,
        email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE customers.email END,
        gstin = CASE WHEN EXCLUDED.gstin <> '' THEN EXCLUDED.gstin ELSE customers.gstin END,
        updated_at = NOW()
      RETURNING id, name_norm
    `;

    const idByNorm = new Map(upsertedCustomers.map((row) => [row.name_norm, row.id]));

    // 3. Bulk upsert customer_purchases with date-safe last_rate protection.
    const validPurchases = purchases.filter((p) => idByNorm.has(p.customerNorm));
    const pCustIds = validPurchases.map((p) => idByNorm.get(p.customerNorm));
    const pNames = validPurchases.map((p) => p.productName);
    const pNorms = validPurchases.map((p) => p.productNorm);
    const pRates = validPurchases.map((p) => p.rate);
    const pDates = validPurchases.map((p) => p.billDate);
    const pUoms = validPurchases.map((p) => p.uom);
    const pGsts = validPurchases.map((p) => p.gst);

    await sql`
      INSERT INTO customer_purchases (
        customer_id,
        product_name,
        product_name_norm,
        last_rate,
        last_bill_date,
        last_uom,
        last_gst,
        updated_at
      )
      SELECT
        u.customer_id,
        u.product_name,
        u.product_name_norm,
        u.last_rate,
        u.last_bill_date,
        u.last_uom,
        u.last_gst,
        NOW()
      FROM UNNEST(
        ${pCustIds}::int[],
        ${pNames}::text[],
        ${pNorms}::text[],
        ${pRates}::numeric[],
        ${pDates}::date[],
        ${pUoms}::text[],
        ${pGsts}::numeric[]
      ) AS u(customer_id, product_name, product_name_norm, last_rate, last_bill_date, last_uom, last_gst)
      ON CONFLICT (customer_id, product_name_norm) DO UPDATE SET
        product_name = CASE
          WHEN EXCLUDED.last_bill_date IS NOT NULL
               AND (customer_purchases.last_bill_date IS NULL OR EXCLUDED.last_bill_date >= customer_purchases.last_bill_date)
            THEN EXCLUDED.product_name
          WHEN EXCLUDED.last_bill_date IS NULL AND customer_purchases.last_bill_date IS NULL
            THEN EXCLUDED.product_name
          ELSE customer_purchases.product_name
        END,
        last_rate = CASE
          WHEN EXCLUDED.last_bill_date IS NOT NULL
               AND (customer_purchases.last_bill_date IS NULL OR EXCLUDED.last_bill_date >= customer_purchases.last_bill_date)
            THEN COALESCE(EXCLUDED.last_rate, customer_purchases.last_rate)
          WHEN EXCLUDED.last_bill_date IS NULL AND customer_purchases.last_bill_date IS NULL
            THEN COALESCE(EXCLUDED.last_rate, customer_purchases.last_rate)
          ELSE customer_purchases.last_rate
        END,
        last_bill_date = CASE
          WHEN EXCLUDED.last_bill_date IS NOT NULL
               AND (customer_purchases.last_bill_date IS NULL OR EXCLUDED.last_bill_date >= customer_purchases.last_bill_date)
            THEN EXCLUDED.last_bill_date
          ELSE customer_purchases.last_bill_date
        END,
        last_uom = CASE
          WHEN EXCLUDED.last_bill_date IS NOT NULL
               AND (customer_purchases.last_bill_date IS NULL OR EXCLUDED.last_bill_date >= customer_purchases.last_bill_date)
               AND EXCLUDED.last_uom <> ''
            THEN EXCLUDED.last_uom
          WHEN EXCLUDED.last_bill_date IS NULL AND customer_purchases.last_bill_date IS NULL
               AND EXCLUDED.last_uom <> ''
            THEN EXCLUDED.last_uom
          ELSE customer_purchases.last_uom
        END,
        last_gst = CASE
          WHEN EXCLUDED.last_bill_date IS NOT NULL
               AND (customer_purchases.last_bill_date IS NULL OR EXCLUDED.last_bill_date >= customer_purchases.last_bill_date)
            THEN COALESCE(EXCLUDED.last_gst, customer_purchases.last_gst)
          WHEN EXCLUDED.last_bill_date IS NULL AND customer_purchases.last_bill_date IS NULL
            THEN COALESCE(EXCLUDED.last_gst, customer_purchases.last_gst)
          ELSE customer_purchases.last_gst
        END,
        updated_at = NOW()
    `;

    return res.status(200).json({
      configured: true,
      importedCustomers: customers.length,
      importedProducts: validPurchases.length,
      skippedRows,
    });
  } catch (err) {
    return res.status(err?.status || 500).json({
      error: { message: err?.message || "Failed to import purchase history." },
    });
  }
}
