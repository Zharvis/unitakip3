import { studentHref } from "@/lib/routes";
import type { SearchEntry, SearchGroupItem, SearchStudent } from "@/lib/search";
import type { I18n, MessageKey } from "@/lib/i18n/core";
import {
  administrationCategoryHref,
  type AdministrationCategory,
  type FixedNavigation,
  type SearchPage,
} from "@/lib/module-manifest";

/** Staff pages outside the Navigation's tree: the inbox (behind the bell) and its Announcements. */
const CORE_PAGES: readonly { href: string; label: MessageKey; keywords?: readonly MessageKey[] }[] = [
  { href: "/inbox", label: "inbox.title", keywords: ["inbox.bellLabel"] },
  { href: "/inbox#announcements", label: "announcements.sectionTitle" },
];

/** Other names an Administration category is found by: Users is the admin console's main page. */
const CATEGORY_KEYWORDS: Readonly<Record<string, readonly MessageKey[]>> = { users: ["admin.usersTitle"] };

/**
 * Everything the palette (staff only) finds: the Students, Groups and Clubs, and the pages of the
 * Navigation (every area and its pages, Administration) that the shell shows this User, so a page
 * they can't open is never offered. Administration's categories (Users only for an admin, as
 * `administration` holds it) are pages too, and so are the inbox and its Announcements.
 */
export function searchEntries({
  students,
  groups,
  pages,
  extraPages,
  administration,
  t,
}: {
  students: readonly SearchStudent[];
  groups: readonly SearchGroupItem[];
  pages: FixedNavigation;
  extraPages: readonly SearchPage[];
  administration: readonly AdministrationCategory[];
  t: I18n["t"];
}): SearchEntry[] {
  const pageEntries = new Map<string, SearchEntry>();
  const addPage = (href: string, label: MessageKey, keywords?: readonly MessageKey[]) => {
    if (pageEntries.has(href)) return;
    const entry: SearchEntry = { kind: "page", key: href, name: t(label), href };
    pageEntries.set(href, keywords?.length ? { ...entry, keywords: keywords.map((k) => t(k)) } : entry);
  };
  for (const area of pages.areas) {
    addPage(area.href, area.label);
    for (const page of area.pages) addPage(page.href, page.label);
  }
  if (pages.bottom.administration) addPage(pages.bottom.administration.href, pages.bottom.administration.label);
  addPage("/settings", "settings.title");
  for (const { href, label, keywords } of CORE_PAGES) addPage(href, label, keywords);
  for (const { id, label } of administration) addPage(administrationCategoryHref(id), label, CATEGORY_KEYWORDS[id]);
  // The Modules' own: a page that exists already is found by this name too.
  for (const { href, label } of extraPages) {
    const existing = pageEntries.get(href);
    if (existing) pageEntries.set(href, { ...existing, keywords: [...(existing.keywords ?? []), t(label)] });
    else addPage(href, label);
  }
  return [
    ...students.map((s) => ({
      kind: "student" as const,
      key: s.publicId,
      name: t("common.fullName", { first: s.firstName, last: s.lastName }),
      href: studentHref(s.publicId),
    })),
    ...groups.map((g) => ({ kind: g.kind, key: g.publicId, name: g.name, href: `/${g.kind}s/${g.publicId}` })),
    ...pageEntries.values(),
  ];
}
