// The roster kinds of Needs attention (docs/CONTEXT.md): what is missing in a Student's Core data,
// for the Students list to count and filter. Pure, so the list and its tests read it the same way.
import type { GroupKind } from "@/lib/group-kind";

/** The flags, in the order the Students list offers them. */
export const ROSTER_FLAGS = ["noGroup", "noAccount"] as const;

export type RosterFlag = (typeof ROSTER_FLAGS)[number];

/** What the classifier reads of a Student. */
export type RosterFlagStudent = {
  isActive: boolean;
  /** The kind of each Group and Club they belong to. */
  groupKinds: readonly GroupKind[];
  /** A Student account is linked to them. */
  hasAccount: boolean;
};

/** The roster flags of one Student; none for an inactive Student. Clubs never count as a Group. */
export function rosterFlags(s: RosterFlagStudent): Set<RosterFlag> {
  const flags = new Set<RosterFlag>();
  if (!s.isActive) return flags;
  if (!s.groupKinds.includes("group")) flags.add("noGroup");
  if (!s.hasAccount) flags.add("noAccount");
  return flags;
}

/** How many of the given flag sets have each flag. */
export function countRosterFlags(all: Iterable<ReadonlySet<RosterFlag>>): Record<RosterFlag, number> {
  const counts: Record<RosterFlag, number> = { noGroup: 0, noAccount: 0 };
  for (const flags of all) for (const f of flags) counts[f]++;
  return counts;
}

/** The flag in the URL's `attention`, or null for none (or anything that isn't one roster flag). */
export function rosterFlagFilter(value: string | string[] | undefined): RosterFlag | null {
  return (ROSTER_FLAGS as readonly string[]).includes(value as string) ? (value as RosterFlag) : null;
}
