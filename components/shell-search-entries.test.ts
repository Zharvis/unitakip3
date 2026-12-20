import { describe, expect, it } from "vitest";
import { searchEntries } from "@/components/shell-search-entries";
import type { FixedNavigation, NavArea, ShellNavItem } from "@/lib/module-manifest";
import { testI18n } from "@/test/i18n";

const { t } = testI18n();

const item = (href: string, label: ShellNavItem["label"]): ShellNavItem => ({
  key: href,
  href,
  label,
  current: false,
  count: null,
  coreIcon: "home",
});
const area = (href: string, label: ShellNavItem["label"], pages: ShellNavItem[]): NavArea => ({
  ...item(href, label),
  id: href,
  pages,
});

const navigation = (administration: boolean): FixedNavigation => ({
  areas: [
    area("/home", "nav.home", []),
    // An area's main page is also its first page: found once.
    area("/duties", "duties.name", [item("/duties", "duties.nav.active"), item("/duties/archive", "duties.nav.archive")]),
  ],
  bottom: { administration: administration ? item("/administration", "nav.administration") : null, bell: item("/inbox", "inbox.title") },
});

const page = (href: string, name: string, keywords?: string[]) => ({ kind: "page", key: href, name, href, ...(keywords && { keywords }) });

describe("searchEntries", () => {
  it("finds the Students, Groups and Clubs, the Navigation's pages, Settings, the inbox and Administration's categories", () => {
    expect(
      searchEntries({
        students: [{ publicId: "s-kaan", firstName: "Kaan", lastName: "Arslan" }],
        groups: [
          { publicId: "g-owls", name: "Owls", kind: "group" },
          { publicId: "c-chess", name: "Chess club", kind: "club" },
        ],
        pages: navigation(true),
        // A Module's other name for a page it has, and a place of its own inside Administration.
        extraPages: [
          { href: "/duties", label: "duties.nav.dutyPlan" },
          { href: "/administration/duties#types", label: "duties.settings.types" },
        ],
        administration: [
          { id: "general", label: "settings.general" },
          { id: "users", label: "admin.title", adminOnly: true },
        ],
        t,
      }),
    ).toEqual([
      { kind: "student", key: "s-kaan", name: "Kaan Arslan", href: "/students/s-kaan" },
      { kind: "group", key: "g-owls", name: "Owls", href: "/groups/g-owls" },
      { kind: "club", key: "c-chess", name: "Chess club", href: "/clubs/c-chess" },
      page("/home", t("nav.home")),
      page("/duties", t("duties.name"), [t("duties.nav.dutyPlan")]),
      page("/duties/archive", t("duties.nav.archive")),
      page("/administration", t("nav.administration")),
      page("/settings", t("settings.title")),
      page("/inbox", t("inbox.title"), [t("inbox.bellLabel")]),
      page("/inbox#announcements", t("announcements.sectionTitle")),
      page("/administration/general", t("settings.general")),
      page("/administration/users", t("admin.title"), [t("admin.usersTitle")]),
      page("/administration/duties#types", t("duties.settings.types")),
    ]);
  });

  it("offers no Administration when the shell shows none", () => {
    const hrefs = searchEntries({ students: [], groups: [], pages: navigation(false), extraPages: [], administration: [], t }).map(
      (e) => e.href,
    );
    expect(hrefs.filter((h) => h.startsWith("/administration"))).toEqual([]);
  });
});
