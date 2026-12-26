import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Local dev: `npm run dev` serves the UI. The PDF/image reader calls /api/extract-pdf,
// which only exists on Vercel — use `vercel dev` locally if you need that feature.
export default defineConfig({
  plugins: [react()],
});
