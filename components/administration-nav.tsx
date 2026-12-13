"use client";

import Link from "next/link";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { administrationCategoryHref, isCurrent, type AdministrationCategory } from "@/lib/module-manifest";

/**
 * Administration's own sub-navigation: a row of links to its categories (General, the Modules',
 * Users for admins, History), the current one marked. The page lists what the User may open, so
 * nothing here hides an entry itself.
 */
export function AdministrationNav({ categories }: { categories: readonly AdministrationCategory[] }) {
  const { t } = useI18n();
  const path = useAppPath();
  return (
    <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label={t("administration.categories")}>
      {categories.map(({ id, label }) => {
        const href = administrationCategoryHref(id);
        const current = isCurrent(path, { href });
        return (
          <Link
            key={id}
            href={href}
            aria-current={current ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 transition-colors ${
              current ? "bg-sunken font-bold text-ink-strong" : "font-semibold text-mute hover:bg-sunken hover:text-ink"
            }`}
          >
            {t(label)}
          </Link>
        );
      })}
    </nav>
  );
}
