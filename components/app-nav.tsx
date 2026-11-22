"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  GraduationCap,
  History,
  Inbox,
  Layers,
  LayoutDashboard,
  MapPin,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { locales } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";

type Label =
  | "nav.board"
  | "nav.students"
  | "nav.groups"
  | "nav.submissions"
  | "nav.myWeek"
  | "nav.uniPlan"
  | "nav.locations"
  | "nav.history"
  | "nav.settings"
  | "nav.admin";

type NavItem = {
  href: string;
  label: Label;
  icon: typeof Users;
  /** Current only on this exact path, not below it (a section whose sibling lives under it). */
  exact?: boolean;
  /** Which count, if any, this item carries. */
  count?: "submissions" | "users";
  adminOnly?: boolean;
};

type Section = "staff" | "student";

/** The daily sections: the top group of the guide, and the whole mini rail. */
const MAIN: Record<Section, readonly NavItem[]> = {
  staff: [
    { href: "/board", label: "nav.board", icon: LayoutDashboard },
    { href: "/students", label: "nav.students", icon: Users },
    { href: "/groups", label: "nav.groups", icon: Layers },
    { href: "/submissions", label: "nav.submissions", icon: Inbox, count: "submissions" },
  ],
  // Student accounts: My week, and their own uni plan.
  student: [
    { href: "/my-week", label: "nav.myWeek", icon: CalendarDays, exact: true },
    { href: "/my-week/uni-plan", label: "nav.uniPlan", icon: GraduationCap },
  ],
};

/** The upkeep sections, below the divider in the full guide only. */
const MORE: readonly NavItem[] = [
  { href: "/locations", label: "nav.locations", icon: MapPin },
  { href: "/history", label: "nav.history", icon: History },
  { href: "/settings", label: "nav.settings", icon: Settings },
  { href: "/admin", label: "nav.admin", icon: ShieldCheck, adminOnly: true, count: "users" },
];

export type NavCounts = {
  /** Uni plan submissions waiting for review. */
  submissions?: number;
  /** Sign-ins waiting for an admin. */
  users?: number;
  isAdmin?: boolean;
};

/** The current path without a locale prefix (URLs normally carry none, but a rewrite can leak one). */
export function useAppPath() {
  const raw = usePathname();
  const first = raw.split("/")[1];
  return locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw;
}

const isCurrent = (path: string | undefined, { href, exact }: NavItem) =>
  path !== undefined && (path === href || (!exact && path.startsWith(`${href}/`)));

function useCount(counts: NavCounts) {
  const { t } = useI18n();
  return (item: NavItem) => {
    const n = item.count === "submissions" ? counts.submissions : item.count === "users" ? counts.users : 0;
    if (!n) return null;
    const label =
      item.count === "submissions" ? t("nav.pendingSubmissions", { count: n }) : t("nav.pendingUsers", { count: n });
    return { n, label };
  };
}

/**
 * The full guide: the daily sections, a divider, then the upkeep sections (admins also get Admin).
 * The current row is a pine wash with pine text. Rendered without `path` or counts as the
 * prerendered shell until the session is known.
 */
export function GuideNav({
  section = "staff",
  counts = {},
  live = true,
}: {
  section?: Section;
  counts?: NavCounts;
  /** false: the prerendered fallback, with no current row (it never reads the path). */
  live?: boolean;
}) {
  if (live) return <GuideNavAt section={section} counts={counts} />;
  return <GuideList section={section} counts={counts} />;
}

function GuideNavAt(props: { section: Section; counts: NavCounts }) {
  return <GuideList {...props} path={useAppPath()} />;
}

function GuideList({ section, counts, path }: { section: Section; counts: NavCounts; path?: string }) {
  const { t } = useI18n();
  const count = useCount(counts);
  const more = section === "staff" ? MORE.filter((m) => !m.adminOnly || counts.isAdmin) : [];

  const row = (item: NavItem) => {
    const current = isCurrent(path, item);
    const c = count(item);
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={current ? "page" : undefined}
          className={`flex h-10 items-center gap-4 rounded-[0.625rem] px-3 text-sm transition-colors [&_svg]:size-5 [&_svg]:shrink-0 ${
            current ? "bg-pine-soft font-bold text-pine" : "font-semibold text-ink hover:bg-sunken"
          }`}
        >
          <item.icon aria-hidden strokeWidth={current ? 2.4 : 2} className={current ? "" : "text-mute"} />
          <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>
          {c && (
            <span className="rounded-full bg-warn-soft px-1.5 text-xs font-bold text-warn" title={c.label}>
              {c.n}
              <span className="sr-only"> · {c.label}</span>
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <>
      <ul className="flex flex-col gap-0.5">{MAIN[section].map(row)}</ul>
      {more.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <h2 className="px-3 pb-1.5 text-base font-bold text-ink">{t("nav.more")}</h2>
          <ul className="flex flex-col gap-0.5">{more.map(row)}</ul>
        </div>
      )}
    </>
  );
}

/**
 * The mini rail (from 768px when the guide is not open): the daily sections as an icon over a small
 * label. The current one sits in a pine-wash pill; Submissions carries its count on the icon.
 */
export function MiniGuideNav({
  section = "staff",
  counts = {},
  live = true,
}: {
  section?: Section;
  counts?: NavCounts;
  live?: boolean;
}) {
  if (live) return <MiniNavAt section={section} counts={counts} />;
  return <MiniList section={section} counts={counts} />;
}

function MiniNavAt(props: { section: Section; counts: NavCounts }) {
  return <MiniList {...props} path={useAppPath()} />;
}

function MiniList({ section, counts, path }: { section: Section; counts: NavCounts; path?: string }) {
  const { t } = useI18n();
  const count = useCount(counts);

  return (
    <ul className="flex flex-col gap-1">
      {MAIN[section].map((item) => {
        const current = isCurrent(path, item);
        const c = count(item);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={current ? "page" : undefined}
              title={t(item.label)}
              className={`group flex flex-col items-center gap-1 rounded-[0.625rem] px-0.5 pt-3.5 pb-3 text-[0.6875rem] leading-tight transition-colors ${
                current ? "font-bold text-pine" : "font-semibold text-ink hover:bg-sunken"
              }`}
            >
              <span
                className={`relative inline-flex h-8 w-12 items-center justify-center rounded-full [&_svg]:size-5 ${
                  current ? "bg-pine-soft" : ""
                }`}
              >
                <item.icon aria-hidden strokeWidth={current ? 2.4 : 2} className={current ? "" : "text-mute"} />
                {c && (
                  <span
                    className="absolute -top-1 start-[calc(50%+0.25rem)] rounded-full bg-warn-soft px-1.5 text-xs leading-4 font-bold text-warn ring-2 ring-ground"
                    title={c.label}
                  >
                    {c.n}
                    <span className="sr-only"> · {c.label}</span>
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{t(item.label)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
