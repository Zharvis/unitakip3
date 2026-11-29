"use client";

import { usePathname } from "next/navigation";
import { locales } from "@/lib/i18n/config";

/** The current path without a locale prefix (URLs normally carry none, but a rewrite can leak one). */
export function useAppPath() {
  const raw = usePathname();
  const first = raw.split("/")[1];
  return locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw;
}
