# Quotation Builder — A-Z Office Suppliers

Turns supplier item lists (single or multiple Excel files, PDFs, or photos) into an
**A-Z Office Suppliers** quotation in the fixed Excel format — borders, fonts, letterhead,
terms, and Authorised Signatory block are baked into the embedded template (`TEMPLATE_B64`).

## Features
- **Multi-file upload**:
  - Drop or select multiple `.xlsx` / `.xls` files at once; every non-empty sheet is queued with unique tab names.
  - Drop or select multiple `.pdf`, `.jpg`, `.png`, and `.webp` files together; pages are read with combined progress, merged into one item list, and scanned for `Bill To` buyer details.
- **Gemini AI extraction (`gemini-3.5-flash-lite`)**:
  - Reads typed PDF tables, scanned forms, and photographed handwritten notes via `/api/extract-pdf`.
  - Handles messy Excel sheets with **Split with AI** and **Extract with AI** assists.
  - Automatic exponential backoff + jitter retries on transient errors and batch-split fallback on truncated replies.
- **Customer Purchase History & AI Product Matching (Neon Postgres)**:
  - Optional — the app works fully without `DATABASE_URL` or `GEMINI_API_KEY_2`.
  - Import flat customer/product sheets or grouped ERP/Tally Partywise/Itemwise reports in 500-row batches (date-safe `last_rate` updates, regular invoices prioritized over Credit Notes).
  - Auto-detects the customer on Step 3 (Excel, PDF, and Image), provides a ranked searchable picker, matches product names to the customer's exact saved names, applies previous rates safely, flags rate conflicts (`Keep Uploaded Rate` / `Use Previous Rate`), and supports per-row **Revert**, **`Revert all`**, and **`Undo`**.

## Files
- `src/App.jsx` — full React app + embedded A-Z Excel template (`TEMPLATE_B64`)
- `src/main.jsx`, `src/index.css`, `index.html` — Vite/React/Tailwind entry points
- `api/_lib/gemini.js` — shared Gemini client with exponential backoff + jitter retries
- `api/_lib/db.js` — Neon Postgres connection + idempotent schema auto-migration
- `api/extract-pdf.js` — PDF/image (`kind: "pages"`) & messy Excel (`kind: "sheet"`) extraction
- `api/customers.js` — list, inspect, and delete saved customers
- `api/import-purchases.js` — chunked, date-safe bulk upsert of purchase history
- `api/match-products.js` — exact + Gemini AI product matching with >200 candidate pre-filtering
- `db/schema.sql` — Postgres schema for A-Z's separate Neon database
- `NEON_SETUP.md` — step-by-step Neon + Gemini + Vercel setup guide

## Run locally
```bash
npm install
npm run dev          # UI only (Excel upload works; /api/* functions require vercel dev)
npx vercel dev       # UI + all /api/* serverless functions (reads .env.local)
```

## Deploy to Vercel
1. Push to GitHub (`main`).
2. Import the repository in Vercel.
3. Add environment variables in **Project Settings → Environment Variables**:
   - `GEMINI_API_KEY`
   - `GEMINI_API_KEY_2`
   - `DATABASE_URL` (see [NEON_SETUP.md](./NEON_SETUP.md))
4. Deploy.

## Notes
- ExcelJS and pdf.js are loaded from cdnjs at runtime (with retry reset on failure).
- To change letterhead text (address, phone, email), edit the template: decode `TEMPLATE_B64`, edit the cell, and re-encode.
