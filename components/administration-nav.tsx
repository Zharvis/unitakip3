"use client";

import { Fragment } from "react";
import Link from "next/link";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { administrationCategoryHref, isCurrent, sectionsFor, type AdministrationCategory } from "@/lib/module-manifest";
import { roster } from "@/lib/roster";

/**
 * Administration's own sub-navigation: a row of links to its categories (General, the Modules',
 * Users for admins, History), the current one marked, then the Roster's pages (Students, Groups,
 * Clubs; on a phone's tab bar only Students has a tab, ADR 0019). The page lists what the User may open, so
 * nothing here hides an entry itself.
 */
export function AdministrationNav({ categories }: { categories: readonly AdministrationCategory[] }) {
  const { t } = useI18n();
  const path = useAppPath();
  const links = [
    ...categories.map(({ id, label }) => ({ href: administrationCategoryHref(id), label })),
    ...sectionsFor(roster, "staff").map(({ href, label }) => ({ href, label })),
  ];
  return (
    <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label={t("administration.categories")}>
      {links.map(({ href, label }, i) => {
        const current = isCurrent(path, { href });
        return (
          <Fragment key={href}>
            {/* A thin rule before the Roster's links: they leave Administration. */}
            {i === categories.length && <span aria-hidden className="mx-1.5 my-1.5 w-px bg-line" />}
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              className={`rounded-full px-3.5 py-1.5 transition-colors ${
                current ? "bg-sunken font-bold text-ink-strong" : "font-semibold text-mute hover:bg-sunken hover:text-ink"
              }`}
            >
              {t(label)}
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
