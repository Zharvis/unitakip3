"use client";

import { Search } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { useSearchPalette } from "@/components/search-palette";
import { useI18n } from "@/lib/i18n/client";

/** Staff Home's own page action on a phone: opening the search palette (the Modules add theirs from their parts). */
export function HomeActions() {
  const { t } = useI18n();
  const { available, open } = useSearchPalette();
  usePageAction(available ? { key: "search", label: t("pageActions.searchStudents"), icon: <Search />, order: 0, run: open } : null);
  return null;
}
