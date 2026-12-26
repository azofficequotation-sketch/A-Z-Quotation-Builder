# Neon Postgres & Vercel Setup — A-Z Office Suppliers

This guide connects **A-Z Office Suppliers Quotation Builder** to its **own separate**
Neon Postgres database and Gemini API keys. Never reuse another company's `DATABASE_URL`
or customer data here.

> The app works gracefully even before these variables are configured:
> - Excel upload, column mapping, review, and quotation download always work.
> - Missing `DATABASE_URL` disables Purchase History silently during upload and shows a setup guide inside the **Purchase History** modal.
> - Missing `GEMINI_API_KEY_2` still resolves exact (case/spacing-insensitive) product matches while skipping AI fuzzy matching.

---

## 1. Create a separate Neon Postgres database

1. Sign in to [https://console.neon.tech](https://console.neon.tech).
2. Click **New Project**.
3. Name it something distinct, e.g. **`az-quotation-builder`**.
4. Choose a region close to your users (e.g. **Singapore — `ap-southeast-1`** or **Mumbai** if available).
5. Copy the **Pooled** connection string (it contains `-pooler` and ends with `?sslmode=require`):
   ```text
   postgresql://USER:PASSWORD@ep-xxxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   ```

### Schema setup (automatic — manual optional)
The API automatically runs the idempotent schema migration (`CREATE TABLE IF NOT EXISTS` +
`ALTER TABLE ... ADD COLUMN IF NOT EXISTS last_bill_date DATE`) on first database request.

If you prefer to create the tables manually right away, open the Neon **SQL Editor** and run
the contents of [`db/schema.sql`](./db/schema.sql).

---

## 2. Create A-Z's Gemini API keys

1. Open [Google AI Studio](https://aistudio.google.com/apikey).
2. Create **two** API keys for A-Z Office Suppliers (keeps extraction and product-matching quotas separate):
   - Key 1 → `GEMINI_API_KEY` (PDF/image reading and messy Excel AI assist)
   - Key 2 → `GEMINI_API_KEY_2` (Purchase History AI product matching)
3. Both endpoints default to **`gemini-3.5-flash-lite`**. Override optionally with:
   - `GEMINI_MODEL` (for `/api/extract-pdf`)
   - `GEMINI_MATCH_MODEL` (for `/api/match-products`)

---

## 3. Configure Vercel Environment Variables

In your **A-Z Quotation Builder** Vercel project:

1. Go to **Settings → Environment Variables**.
2. Add the following for **Production** (and **Preview** / **Development** if desired):

| Variable | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for PDF/image/AI assist) | Calls Gemini from `/api/extract-pdf` |
| `GEMINI_API_KEY_2` | Recommended | Calls Gemini from `/api/match-products` |
| `DATABASE_URL` | Yes (for Purchase History) | A-Z's Neon Postgres connection string |
| `GEMINI_MODEL` | Optional | Overrides default `gemini-3.5-flash-lite` in `/api/extract-pdf` |
| `GEMINI_MATCH_MODEL` | Optional | Overrides default `gemini-3.5-flash-lite` in `/api/match-products` |

3. Trigger a **Redeploy** so the new environment variables take effect.

> Alternatively, you can use the **Neon** integration in Vercel's Storage tab to auto-inject
> `DATABASE_URL` into a brand-new Neon database dedicated to this project.

---

## 4. Local Development (optional)

Copy `.env.example` to `.env.local`, fill in A-Z's values, and run:

```bash
npm install
npx vercel dev
```

`.env.local` is gitignored and must never be committed.
