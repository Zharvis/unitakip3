// The Roster (ADR 0011): Students, Groups and Clubs as a Core area of the staff app. It describes
// itself to the shell the way a Module's manifest does, but it is Core: not an entry in the Module
// registry, so it has no Settings section, History or Notifications of a Module. Its tile on Home
// gets its summary from `rosterSummary` in lib/students.ts, which also reads the Students list.
//
// Client-safe: the Roster's definition, and what its pages read from the URL (the Students list's
// Needs attention filter, the Student page's tab).
import { createElement } from "react";
import { BookUser, Layers, Shapes, Users } from "@/components/roster-icons";
import type { RosterArea } from "@/lib/module-manifest";
import { firstParam } from "@/lib/search-params";

export const roster = {
  id: "roster",
  name: "nav.roster",
  icon: createElement(BookUser),
  // Everything at or below these is shown as the Roster, including the plan editors
  // (/students/[id]/plan, /groups/[id]/plan, /clubs/[id]/plan), which are Schedules' pages.
  prefixes: ["/students", "/groups", "/clubs"],
  sections: {
    staff: [
      { href: "/students", label: "nav.students", icon: createElement(Users), shortcut: true },
      { href: "/groups", label: "nav.groups", icon: createElement(Layers), shortcut: true },
      { href: "/clubs", label: "nav.clubs", icon: createElement(Shapes) },
    ],
    // Student accounts have no Roster.
    student: [],
  },
} satisfies RosterArea;

// ── The Students list's Needs attention (docs/CONTEXT.md) ────

/**
 * The Roster's kinds of Needs attention, in the order the Students list offers them: no Group
 * (Clubs don't count) and no linked Student account. `students.list` counts and filters them.
 */
export const ROSTER_FLAGS = ["noGroup", "noAccount"] as const;

export type RosterFlag = (typeof ROSTER_FLAGS)[number];

/** The flag in the URL's `attention`, or null for none (or anything that isn't one roster flag). */
export function rosterFlagFilter(value: string | string[] | undefined): RosterFlag | null {
  return (ROSTER_FLAGS as readonly string[]).includes(value as string) ? (value as RosterFlag) : null;
}

// ── The Student page's tabs ──────────────────────────────────
// Overview for the Core parts, then one tab per Module that offers a Student panel (ADR 0011).

/** The search param naming the open tab. */
export const STUDENT_TAB_PARAM = "tab";

/** The tab of the Core parts: details, Student account, memberships, delete. */
export const OVERVIEW_TAB = "overview";

/**
 * The tab the Student page opens: `value` when it names Overview or one of `panelModuleIds` (the
 * Modules offering a Student panel, in Module order), otherwise the first Module's tab. With no
 * such Module there is only Overview.
 */
export function studentTab(value: string | string[] | undefined, panelModuleIds: readonly string[]): string {
  const asked = firstParam(value);
  if (asked !== undefined && (asked === OVERVIEW_TAB || panelModuleIds.includes(asked))) return asked;
  return panelModuleIds[0] ?? OVERVIEW_TAB;
}
