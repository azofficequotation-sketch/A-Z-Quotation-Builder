// Shared Gemini REST helper with exponential backoff + jitter retries.
// Used by /api/extract-pdf (GEMINI_API_KEY) and /api/match-products (GEMINI_API_KEY_2).

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_MATCH_MODEL = "gemini-3.5-flash-lite";

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const TRANSIENT_MSG_RE =
  /high demand|overloaded|temporarily unavailable|try again|rate limit|resource exhausted|quota exceeded|service unavailable|deadline exceeded|fetch failed/i;

export function safeParseJson(raw) {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function extractJsonFromText(raw) {
  if (typeof raw !== "string") return null;
  let cleaned = raw.trim();
  // Strip markdown code fences if the model ever wraps JSON in them.
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  const direct = safeParseJson(cleaned);
  if (direct !== null) return direct;

  // Fallback: locate the outermost JSON object or array.
  const firstObj = cleaned.indexOf("{");
  const firstArr = cleaned.indexOf("[");
  let start = -1;
  let closeChar = "";
  if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
    start = firstObj;
    closeChar = "}";
  } else if (firstArr !== -1) {
    start = firstArr;
    closeChar = "]";
  }
  if (start === -1) return null;

  const end = cleaned.lastIndexOf(closeChar);
  if (end <= start) return null;
  return safeParseJson(cleaned.slice(start, end + 1));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeBackoffMs(attempt, baseDelayMs) {
  const exp = baseDelayMs * Math.pow(2, attempt - 1);
  const jitter = Math.floor(Math.random() * 400);
  return exp + jitter;
}

function getGeminiErrorMessage(data, fallbackText, status) {
  if (data && typeof data === "object") {
    if (typeof data.error?.message === "string" && data.error.message.trim()) {
      return data.error.message.trim();
    }
    if (typeof data.message === "string" && data.message.trim()) {
      return data.message.trim();
    }
  }
  const snippet = String(fallbackText || "").trim().slice(0, 220);
  return snippet || `Gemini API request failed (status ${status}).`;
}

/**
 * Calls Gemini generateContent with exponential backoff + jitter (up to maxAttempts).
 * Retries on 429 / 500 / 502 / 503 / 504, network errors, and transient "high demand" errors.
 */
export async function fetchGeminiWithRetry({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  payload,
  maxAttempts = 3,
  baseDelayMs = 800,
  timeoutMs = 50000,
}) {
  if (!apiKey) {
    const err = new Error("Gemini API key is not set on the server.");
    err.status = 500;
    throw err;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const rawText = await response.text();
      const data = safeParseJson(rawText);

      if (!response.ok) {
        const msg = getGeminiErrorMessage(data, rawText, response.status);
        const shouldRetry =
          RETRYABLE_STATUSES.has(response.status) || TRANSIENT_MSG_RE.test(msg);

        const err = new Error(msg);
        err.status = response.status;
        err.retryable = shouldRetry;
        lastError = err;

        if (shouldRetry && attempt < maxAttempts) {
          await sleep(computeBackoffMs(attempt, baseDelayMs));
          continue;
        }
        throw err;
      }

      const candidate = data?.candidates?.[0] || null;
      const parts = candidate?.content?.parts || [];
      const text = parts
        .map((p) => (typeof p?.text === "string" ? p.text : ""))
        .join("");
      const finishReason = candidate?.finishReason || "";
      const truncated = finishReason === "MAX_TOKENS";

      return { text, finishReason, truncated, raw: data };
    } catch (err) {
      const isAbort = err?.name === "AbortError";
      const isNetwork =
        isAbort ||
        err?.name === "TypeError" ||
        TRANSIENT_MSG_RE.test(String(err?.message || ""));
      const shouldRetry = err?.retryable === true || (err?.status == null && isNetwork);

      if (isAbort) {
        const timeoutErr = new Error("Gemini API request timed out.");
        timeoutErr.status = 504;
        timeoutErr.retryable = true;
        lastError = timeoutErr;
      } else {
        lastError = err;
      }

      if (shouldRetry && attempt < maxAttempts) {
        await sleep(computeBackoffMs(attempt, baseDelayMs));
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new Error("Gemini API request failed.");
}
