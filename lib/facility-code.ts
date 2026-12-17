/**
 * Pure helpers for normalizing, validating, and formatting 8-character uppercase Crockford Base32
 * Facility codes (`XXXX-XXXX` for display; `facilities.join_code` in Postgres).
 */

export const FACILITY_CODE_LENGTH = 8;
export const FACILITY_CODE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/** Normalizes a raw Facility code by trimming, uppercasing, and stripping whitespace and hyphens. */
export function normalizeFacilityCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, "");
}

/** Returns the normalized 8-char uppercase Crockford Base32 code, or null if malformed. */
export function parseFacilityCode(raw: string): string | null {
  const normalized = normalizeFacilityCode(raw);
  return FACILITY_CODE_RE.test(normalized) ? normalized : null;
}

/** True when `raw` normalizes to a valid 8-char uppercase Crockford Base32 Facility code. */
export function isValidFacilityCode(raw: string): boolean {
  return parseFacilityCode(raw) !== null;
}

/** Formats a valid Facility code as `XXXX-XXXX`; otherwise returns the normalized input. */
export function formatFacilityCode(raw: string): string {
  const normalized = normalizeFacilityCode(raw);
  if (!FACILITY_CODE_RE.test(normalized)) return normalized;
  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}
