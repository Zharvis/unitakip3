// Reading a page's search params (client-safe). A param given twice (`?a=1&a=2`) arrives as an
// array; the pages read its first value.
import { isDayKey } from "@/lib/time";

/** A page's search params, as Next.js hands them over. */
export type SearchParams = Record<string, string | string[] | undefined>;

/** The first value of a search param, or undefined when it is missing. */
export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** A search param's day as "YYYY-MM-DD", or null when it is missing or not a real day. */
export function dayParam(value: string | string[] | undefined): string | null {
  const v = firstParam(value);
  return v !== undefined && isDayKey(v) ? v : null;
}
