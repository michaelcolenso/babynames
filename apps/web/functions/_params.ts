// Shared query/path parameter parsing helpers for Pages Functions.

/**
 * Decode a URL path or query component safely. Returns null on malformed
 * percent-encoding instead of throwing URIError (which otherwise bubbles into
 * a generic 503).
 */
export function safeDecodeURIComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

/**
 * Parse an integer query parameter and clamp it into [min, max].
 * Falls back when null, empty, or non-finite so D1 never receives NaN or -1.
 */
export function parseClampedInt(
  raw: string | null,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === null || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}
