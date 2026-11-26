"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useState } from "react";
import { ChevronDown, ChevronUp, House, ShieldCheck } from "lucide-react";
import { locales } from "@/lib/i18n/config";
import { Bone, Skeleton } from "@/components/skeleton";
import { useI18n } from "@/lib/i18n/client";
import {
  currentSection,
  isCurrent,
  sectionsAt,
  type GuideCounts,
  type GuideEntry,
  type GuideLists,
  type GuideRow,
  type ManifestIcon,
  type ModuleManifest,
  type Shell,
} from "@/lib/module-manifest";

/**
 * What both guides are built from: every Module's manifest (from the registry, passed down by the
 * shell layout), the viewer's Home, and once the session is known each Module's counts and member
 * lists, keyed by Module id. The client shows only the current Module's.
 */
type GuideProps = {
  shell: Shell;
  /** Where Home goes: the viewer's landing page. */
  home: string;
  modules: readonly ModuleManifest[];
  counts?: Record<string, GuideCounts>;
  /** Undefined while loading: the rows that list members hold bones. */
  lists?: Record<string, GuideLists>;
  /** false: the prerendered fallback, with no current row (it never reads the path). */
  live?: boolean;
};

/** A row with its current state, count and members resolved. */
type Row = Pick<GuideRow, "href" | "label" | "list"> & {
  key: string;
  icon: ManifestIcon;
  current: boolean;
  count?: { n: number; label: string };
  /** Members listed under the row; undefined while they load. */
  members?: GuideEntry[];
  /** Index of the current member in `members`, or -1. */
  currentMember: number;
};

/** The current path without a locale prefix (URLs normally carry none, but a rewrite can leak one). */
export function useAppPath() {
  const raw = usePathname();
  const first = raw.split("/")[1];
  return locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw;
}

const HOME_ICON = <House />;

/**
 * Home, then the guide's rows at `path`: inside a Module its sections, on a Core page one link per
 * Module. Without a path (the prerendered fallback) the first Module's sections, where most
 * visits are.
 */
function guideRows({ shell, home, modules, counts, lists }: GuideProps, path: string | undefined): Row[] {
  const rows: GuideRow[] =
    path === undefined
      ? (modules[0]?.sections[shell] ?? []).map((s) => ({ ...s, module: modules[0].id }))
      : sectionsAt(modules, shell, path);
  const homeRow: Row = {
    key: "home",
    href: home,
    label: "nav.home",
    icon: HOME_ICON,
    current: path === home,
    currentMember: -1,
  };
  const currentHref = currentSection(path, rows);
  return [
    homeRow,
    ...rows.map((r) => {
      const members = r.list ? (lists ? (lists[r.module]?.[r.href] ?? []) : undefined) : undefined;
      const currentMember = members && path ? members.findIndex((e) => isCurrent(path, { href: e.href })) : -1;
      return {
        key: `${r.module}:${r.href}`,
        href: r.href,
        label: r.label,
        icon: r.icon,
        list: r.list,
        // The row is current on its own pages, but hands the highlight to a listed member.
        current: r.href === currentHref && currentMember === -1,
        count: counts?.[r.module]?.[r.href],
        members,
        currentMember,
      };
    }),
  ];
}

/**
 * The row's icon at 20px: Mute and the normal stroke, or a heavier stroke while current. Styled
 * from a wrapper, never cloned: the icon is a client reference from a server-rendered manifest, and
 * until its module loads React hands it over as a lazy node, which cloneElement turns into an
 * element of undefined type ("Element type is invalid").
 */
const rowIcon = (icon: ManifestIcon, current: boolean) => (
  <span
    aria-hidden
    className={`inline-flex shrink-0 ${current ? "[&_svg]:stroke-[2.4]" : "text-mute [&_svg]:stroke-2"}`}
  >
    {icon}
  </span>
);

/**
 * The full guide: Home, then the current Module's sections (Students and Groups each followed by
 * their members), or on a Core page a link per Module, with hairlines between the sections. (Admin
 * sits in the top bar; History and Settings, with Locations inside it, in the account menu.) The
 * current row is a pine wash with pine text. Rendered without a path as the prerendered shell
 * until the session is known.
 */
export function GuideNav({ live = true, ...props }: GuideProps) {
  if (live) return <GuideNavAt {...props} />;
  return <GuideList rows={guideRows(props, undefined)} shell={props.shell} />;
}

function GuideNavAt(props: GuideProps) {
  return <GuideList rows={guideRows(props, useAppPath())} shell={props.shell} />;
}

const rowBase = "flex h-10 items-center rounded-[0.625rem] text-sm transition-colors";
const rowTone = (current: boolean) =>
  current ? "bg-pine-soft font-bold text-pine" : "font-semibold text-ink hover:bg-sunken";

function GuideList({ rows, shell }: { rows: Row[]; shell: Shell }) {
  const { t } = useI18n();

  const row = (item: Row) => (
    <li key={item.key}>
      <Link
        href={item.href}
        aria-current={item.current ? "page" : undefined}
        className={`${rowBase} gap-4 px-3 [&_svg]:size-5 [&_svg]:shrink-0 ${rowTone(item.current)}`}
      >
        {rowIcon(item.icon, item.current)}
        <span className="min-w-0 flex-1 truncate">{t(item.label)}</span>
        {item.count && (
          <span className="rounded-full bg-warn-soft px-1.5 text-xs font-bold text-warn" title={item.count.label}>
            {item.count.n}
            <span className="sr-only"> · {item.count.label}</span>
          </span>
        )}
      </Link>
    </li>
  );

  // Student accounts: one short list. Staff: each section in its own block between hairlines,
  // Students and Groups each followed by their members, like a video site's subscriptions.
  if (shell === "student") return <ul className="flex flex-col gap-0.5">{rows.map(row)}</ul>;

  let listed = 0;
  return (
    <div className="flex flex-col">
      {rows.map((item, i) => {
        const shift = item.list ? (listed++ * 3) % BONE_W.length : 0;
        return (
          <Fragment key={item.key}>
            {i > 0 && <hr className="my-3 border-line" />}
            <ul className="flex flex-col gap-0.5">
              {row(item)}
              {item.list && item.members && item.members.length > 0 && (
                <EntryRows list={item.members} fold={item.list.fold} currentIndex={item.currentMember} />
              )}
            </ul>
            {/* Until the session's members arrive, bones hold their rows so nothing below jumps. */}
            {item.list && !item.members && <SkeletonEntryRows {...item.list} shift={shift} />}
          </Fragment>
        );
      })}
    </div>
  );
}

// Fixed widths, so the bones read as varied names without changing between renders.
const BONE_W = ["w-24", "w-20", "w-28", "w-[5.5rem]", "w-[4.5rem]", "w-[6.5rem]", "w-[5rem]"];

/**
 * A section's folded member list as bones: the same 40px rows, then the "Show more" row for a
 * long list. `shift` is where it starts in BONE_W, so neighbouring sections differ.
 */
function SkeletonEntryRows({ fold, long, shift }: { fold: number; long?: boolean; shift: number }) {
  const { t } = useI18n();
  const rows = fold + (long ? 1 : 0);
  return (
    <Skeleton label={t("common.loading")} className="mt-0.5 flex flex-col gap-0.5">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-10 items-center gap-3.5 ps-2.5 pe-3">
          {i === fold ? <Bone className="mx-0.5 size-5 rounded-md" /> : <Bone className="size-6" />}
          <Bone className={`h-2.5 ${BONE_W[(i + shift) % BONE_W.length]}`} />
        </div>
      ))}
    </Skeleton>
  );
}

/**
 * The members under a section row: a 24px round mark in the icon's column and the name in the
 * label's, with a heading before a member that carries one (students under their Group). Folded
 * to the first `fold` behind "Show more" (one fold across the headings); the current member
 * always shows.
 */
function EntryRows({ list, fold, currentIndex }: { list: GuideEntry[]; fold: number; currentIndex: number }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const foldable = list.length > fold + 1;
  const shown = !foldable || open || currentIndex >= fold ? list : list.slice(0, fold);
  const MoreIcon = open ? ChevronUp : ChevronDown;

  return (
    <>
      {shown.map((e, i) => {
        const current = i === currentIndex;
        return (
          <Fragment key={e.href}>
            {e.heading !== undefined && (
              <li className={`truncate ps-12 pe-3 pb-1 text-xs font-bold text-mute ${i > 0 ? "pt-3" : "pt-2"}`}>
                {e.heading}
              </li>
            )}
            <li>
              <Link
                href={e.href}
                aria-current={current ? "page" : undefined}
                className={`${rowBase} gap-3.5 ps-2.5 pe-3 ${rowTone(current)}`}
              >
                {e.initials === undefined ? (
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
                {e.flag && (
                  <span title={e.flag} className="size-1.5 shrink-0 rounded-full bg-warn">
                    <span className="sr-only">{e.flag}</span>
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
 * The mini rail (from 768px when the guide is not open): the guide's rows as an icon over a small
 * label. The current one sits in a pine-wash pill; a row's count sits on its icon.
 */
export function MiniGuideNav({ live = true, ...props }: Omit<GuideProps, "lists">) {
  if (live) return <MiniNavAt {...props} />;
  return <MiniList rows={guideRows(props, undefined)} />;
}

function MiniNavAt(props: Omit<GuideProps, "lists" | "live">) {
  return <MiniList rows={guideRows(props, useAppPath())} />;
}

function MiniList({ rows }: { rows: Row[] }) {
  const { t } = useI18n();

  return (
    <ul className="flex flex-col gap-1">
      {rows.map((item) => {
        const { current, count: c } = item;
        return (
          <li key={item.key}>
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
                {rowIcon(item.icon, current)}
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
