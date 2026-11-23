"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Shapes,
  ShieldCheck,
  Users,
} from "lucide-react";
import { locales } from "@/lib/i18n/config";
import { Bone, Skeleton } from "@/components/skeleton";
import { useI18n } from "@/lib/i18n/client";

type Label =
  | "nav.board"
  | "nav.exceptions"
  | "nav.students"
  | "nav.groups"
  | "nav.clubs"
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
    // Everyone's running and upcoming Exceptions, for a shift handover.
    { href: "/exceptions", label: "nav.exceptions", icon: CalendarClock },
    // Uni plan submissions are reviewed on each student's page, so Students carries their count.
    // The full list of submissions lives behind Settings.
    { href: "/students", label: "nav.students", icon: Users, count: "submissions" },
    { href: "/groups", label: "nav.groups", icon: Layers },
    { href: "/clubs", label: "nav.clubs", icon: Shapes },
  ],
  // Student accounts: My week, and their own uni plan.
  student: [
    { href: "/my-week", label: "nav.myWeek", icon: CalendarDays, exact: true },
    { href: "/my-week/uni-plan", label: "nav.uniPlan", icon: GraduationCap },
  ],
};

/** One student, Group or Club listed in the guide, already named and sorted for display. */
export type GuideEntry = {
  id: number;
  name: string;
  /** Students: the avatar's letters. */
  initials?: string;
  /** Groups and Clubs: the mark's colour. */
  color?: string | null;
  /** Students: a Uni plan submission waits for review. */
  flagged?: boolean;
};

/** Students: one Group with its students, already sorted; `group` is null for those with no Group. */
export type GuideStudentSection = { group: { id: number; name: string } | null; students: GuideEntry[] };

export type GuideEntries = { students: GuideStudentSection[]; groups: GuideEntry[]; clubs: GuideEntry[] };

type EntryKind = keyof GuideEntries;

/** The sections whose members are listed under their row. */
const ENTRY_KIND: Record<string, EntryKind | undefined> = { "/students": "students", "/groups": "groups", "/clubs": "clubs" };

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

const isCurrent = (path: string | undefined, { href, exact }: Pick<NavItem, "href" | "exact">) =>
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
 * The full guide: the daily sections, Students and Groups each followed by their members, with
 * hairlines between the sections. (Admin sits in the top bar; History and Settings, with
 * Locations inside it, in the account menu.) The current row is a pine wash with pine text. Rendered without `path` or counts as the
 * prerendered shell until the session is known.
 */
export function GuideNav({
  section = "staff",
  counts = {},
  entries,
  live = true,
}: {
  section?: Section;
  counts?: NavCounts;
  /** Staff: the students and groups listed under their section rows. */
  entries?: GuideEntries;
  /** false: the prerendered fallback, with no current row (it never reads the path). */
  live?: boolean;
}) {
  if (live) return <GuideNavAt section={section} counts={counts} entries={entries} />;
  return <GuideList section={section} counts={counts} entries={entries} />;
}

function GuideNavAt(props: { section: Section; counts: NavCounts; entries?: GuideEntries }) {
  return <GuideList {...props} path={useAppPath()} />;
}

const rowBase = "flex h-10 items-center rounded-[0.625rem] text-sm transition-colors";
const rowTone = (current: boolean) =>
  current ? "bg-pine-soft font-bold text-pine" : "font-semibold text-ink hover:bg-sunken";

function GuideList({
  section,
  counts,
  entries,
  path,
}: {
  section: Section;
  counts: NavCounts;
  entries?: GuideEntries;
  path?: string;
}) {
  const { t } = useI18n();
  const count = useCount(counts);

  const row = (item: NavItem, current: boolean) => {
    const c = count(item);
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={current ? "page" : undefined}
          className={`${rowBase} gap-4 px-3 [&_svg]:size-5 [&_svg]:shrink-0 ${rowTone(current)}`}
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

  // Student accounts: one short list. Staff: each daily section in its own block between hairlines,
  // Students and Groups each followed by their members, like a video site's subscriptions.
  if (section === "student") {
    return <ul className="flex flex-col gap-0.5">{MAIN.student.map((item) => row(item, isCurrent(path, item)))}</ul>;
  }

  return (
    <div className="flex flex-col">
      {MAIN.staff.map((item, i) => {
        const kind = ENTRY_KIND[item.href] ?? null;
        const sections = kind === "students" ? entries?.students : undefined;
        const list = kind === "students" ? sections?.flatMap((s) => s.students) : kind ? entries?.[kind] : undefined;
        const currentIndex = list && path ? list.findIndex((e) => isCurrent(path, { href: entryHref(kind!, e) })) : -1;
        // The section row is current on its own pages, but hands the highlight to a listed member.
        const current = isCurrent(path, item) && currentIndex === -1;
        return (
          <Fragment key={item.href}>
            {i > 0 && <hr className="my-3 border-line" />}
            <ul className="flex flex-col gap-0.5">
              {row(item, current)}
              {kind && list && list.length > 0 && (
                <EntryRows kind={kind} list={list} sections={sections} currentIndex={currentIndex} />
              )}
            </ul>
            {/* Until the session's members arrive, bones hold their rows so nothing below jumps. */}
            {kind && !entries && <SkeletonEntryRows kind={kind} />}
          </Fragment>
        );
      })}
    </div>
  );
}

// Fixed widths, so the bones read as varied names without changing between renders.
const BONE_W = ["w-24", "w-20", "w-28", "w-[5.5rem]", "w-[4.5rem]", "w-[6.5rem]", "w-[5rem]"];

/** A section's folded member list as bones: the same 40px rows, then the "Show more" row for Students. */
function SkeletonEntryRows({ kind }: { kind: EntryKind }) {
  const { t } = useI18n();
  const rows = FOLD[kind] + (kind === "students" ? 1 : 0);
  return (
    <Skeleton label={t("common.loading")} className="mt-0.5 flex flex-col gap-0.5">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-10 items-center gap-3.5 ps-2.5 pe-3">
          {i === FOLD[kind] ? (
            <Bone className="mx-0.5 size-5 rounded-md" />
          ) : (
            <Bone className="size-6" />
          )}
          <Bone className={`h-2.5 ${BONE_W[(i + BONE_SHIFT[kind]) % BONE_W.length]}`} />
        </div>
      ))}
    </Skeleton>
  );
}

/** How many members a section shows before "Show more". */
const FOLD = { students: 7, groups: 5, clubs: 5 } as const;

/** Where each section starts in BONE_W, so neighbouring sections don't repeat the same widths. */
const BONE_SHIFT = { students: 0, groups: 3, clubs: 5 } as const;

const entryHref = (kind: EntryKind, e: GuideEntry) => `/${kind}/${e.id}`;

/**
 * The members under a section row: a 24px round mark in the icon's column and the name in the
 * label's. Students come under a heading per Group (`sections`), unless none of them has a Group.
 * Folded to the first few behind "Show more" (one fold across the headings); the current member
 * always shows.
 */
function EntryRows({
  kind,
  list,
  sections,
  currentIndex,
}: {
  kind: EntryKind;
  list: GuideEntry[];
  /** Students: `list` split by Group, in the same order. */
  sections?: GuideStudentSection[];
  currentIndex: number;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const fold = FOLD[kind];
  const foldable = list.length > fold + 1;
  const shown = !foldable || open || currentIndex >= fold ? list : list.slice(0, fold);
  const MoreIcon = open ? ChevronUp : ChevronDown;
  // Where each Group's heading goes: before the index of its first student in `list`.
  const headings = new Map<number, string>();
  if (sections && sections.some((s) => s.group)) {
    let at = 0;
    for (const s of sections) {
      headings.set(at, s.group?.name ?? t("students.groups.noGroup"));
      at += s.students.length;
    }
  }

  return (
    <>
      {shown.map((e, i) => {
        const current = i === currentIndex;
        const heading = headings.get(i);
        return (
          <Fragment key={e.id}>
            {heading !== undefined && (
              <li className={`truncate ps-12 pe-3 pb-1 text-xs font-bold text-mute ${i > 0 ? "pt-3" : "pt-2"}`}>
                {heading}
              </li>
            )}
            <li>
              <Link
                href={entryHref(kind, e)}
                aria-current={current ? "page" : undefined}
                className={`${rowBase} gap-3.5 ps-2.5 pe-3 ${rowTone(current)}`}
              >
                {kind !== "students" ? (
                  <span
                    aria-hidden
                    className="room room-ink grid size-6 shrink-0 place-items-center rounded-full! text-xs font-bold"
                    style={{ "--c": e.color ?? undefined } as React.CSSProperties}
                  >
                    {e.name.trim().charAt(0).toLocaleUpperCase(locale)}
                  </span>
                ) : (
                  <span
                    aria-hidden
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-[0.625rem] font-bold tracking-[0.02em] ${
                      current ? "bg-surface text-pine" : "bg-line-strong text-ink/70"
                    }`}
                  >
                    {e.initials}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">{e.name}</span>
                {e.flagged && (
                  <span title={t("nav.pendingSubmission")} className="size-1.5 shrink-0 rounded-full bg-warn">
                    <span className="sr-only">{t("nav.pendingSubmission")}</span>
                  </span>
                )}
              </Link>
            </li>
          </Fragment>
        );
      })}
      {foldable && currentIndex < fold && (
        <li>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className={`${rowBase} w-full gap-4 px-3 text-start [&_svg]:size-5 [&_svg]:shrink-0 ${rowTone(false)}`}
          >
            <MoreIcon aria-hidden className="text-mute" />
            <span className="min-w-0 flex-1 truncate">{t(open ? "nav.showFewer" : "nav.showMore")}</span>
          </button>
        </li>
      )}
    </>
  );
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
