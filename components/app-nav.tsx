"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, GraduationCap, Layers, LayoutDashboard, ShieldCheck, Users } from "lucide-react";
import { locales } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";

type Label =
  | "nav.board"
  | "nav.students"
  | "nav.groups"
  | "nav.myWeek"
  | "nav.uniPlan";

type NavItem = {
  href: string;
  label: Label;
  icon: typeof Users;
  /** Current only on this exact path, not below it (a section whose sibling lives under it). */
  exact?: boolean;
  /** Which count, if any, this item carries. */
  count?: "submissions";
};

type Section = "staff" | "student";

/** The daily sections: the top group of the guide, and the whole mini rail. */
const MAIN: Record<Section, readonly NavItem[]> = {
  staff: [
    { href: "/board", label: "nav.board", icon: LayoutDashboard },
    // Uni plan submissions are reviewed on each student's page, so Students carries their count.
    // The full list of submissions lives behind Settings.
    { href: "/students", label: "nav.students", icon: Users, count: "submissions" },
    { href: "/groups", label: "nav.groups", icon: Layers },
  ],
  // Student accounts: My week, and their own uni plan.
  student: [
    { href: "/my-week", label: "nav.myWeek", icon: CalendarDays, exact: true },
    { href: "/my-week/uni-plan", label: "nav.uniPlan", icon: GraduationCap },
  ],
};

export type NavCounts = {
  /** Uni plan submissions waiting for review. */
  submissions?: number;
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
    const n = item.count === "submissions" ? counts.submissions : 0;
    if (!n) return null;
    return { n, label: t("nav.pendingSubmissions", { count: n }) };
  };
}

/**
 * The full guide: the daily sections. (Admin sits in the top bar; History and Settings, with
 * Locations inside it, in the account menu.) The current row is a pine wash with pine text. Rendered without `path` or counts as the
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

  return <ul className="flex flex-col gap-0.5">{MAIN[section].map(row)}</ul>;
}

/**
 * The mini rail (from 768px when the guide is not open): the daily sections as an icon over a small
 * label. The current one sits in a pine-wash pill; Students carries the pending submissions count on the icon.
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

/**
 * Admin, in the top bar just before the avatar (admins only): a Sunken pill with the shield icon and
 * label (icon only below 640px), the pending sign-ins as a Warn Wash count, Pine Wash while current.
 */
export function AdminLink({ pending = 0 }: { pending?: number }) {
  const { t } = useI18n();
  const path = useAppPath();
  const current = path === "/admin" || path.startsWith("/admin/");
  const pendingLabel = pending ? t("nav.pendingUsers", { count: pending }) : undefined;
  return (
    <Link
      href="/admin"
      aria-current={current ? "page" : undefined}
      title={pendingLabel}
      className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm transition-colors sm:px-3.5 [&_svg]:size-5 ${
        current ? "bg-pine-soft font-bold text-pine" : "bg-sunken font-semibold text-ink hover:bg-line-strong"
      }`}
    >
      <ShieldCheck aria-hidden strokeWidth={current ? 2.4 : 2} />
      <span className="sr-only sm:not-sr-only">{t("nav.admin")}</span>
      {!!pending && (
        <span className="rounded-full bg-warn-soft px-1.5 text-xs font-bold text-warn max-sm:absolute max-sm:-end-1 max-sm:-top-1 max-sm:ring-2 max-sm:ring-ground">
          {pending}
          <span className="sr-only"> · {pendingLabel}</span>
        </span>
      )}
    </Link>
  );
}
