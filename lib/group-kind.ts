import { parsePublicId } from "@/lib/action";
import { firstParam } from "@/lib/search-params";
import type { Database } from "@/lib/database.types";

/**
 * Groups and Clubs share one model (docs/adr/0001-clubs-share-the-group-model.md), told apart by
 * their kind. The Group pages and their actions take the kind they show, and every query on
 * `groups` filters by it, so a Club opened through a Group route (or the other way round) is not
 * found.
 */
export type GroupKind = Database["public"]["Enums"]["group_kind"];

/**
 * Per kind: where its pages live, the message namespace for the strings that name the kind, its
 * nav entry, the label of its section in a list of both kinds, and the error for an id that isn't
 * one of its kind. The key order (Groups first) is the order the kinds are listed in.
 */
export const KIND = {
  group: { path: "/groups", ns: "groups", nav: "nav.groups", label: "groups.title", invalid: "errors.invalidGroup" },
  club: { path: "/clubs", ns: "clubs", nav: "nav.clubs", label: "clubs.title", invalid: "errors.invalidClub" },
} as const satisfies Record<
  GroupKind,
  { path: string; ns: string; nav: `nav.${string}`; label: `${string}.title`; invalid: `errors.${string}` }
>;

const KINDS = Object.keys(KIND) as GroupKind[];

/** Whether an untrusted value (e.g. a Server Action argument) is a kind. */
export function isGroupKind(value: unknown): value is GroupKind {
  return typeof value === "string" && Object.hasOwn(KIND, value);
}

export type KindSection<T> = { kind: GroupKind; label: (typeof KIND)[GroupKind]["label"]; items: T[] };

/**
 * Splits a list of Groups and Clubs into one labelled section per kind, Groups first. Items keep
 * their order. Every kind gets a section, even an empty one; a picker that lists only the
 * non-empty ones filters them out.
 */
export function kindSections<T extends { kind: GroupKind }>(groups: readonly T[]): KindSection<T>[] {
  return KINDS.map((kind) => ({ kind, label: KIND[kind].label, items: groups.filter((g) => g.kind === kind) }));
}

/**
 * The Group filter (a Group or a Club, one id space) from a page's `?group=`: the board, the
 * student list, Upcoming Exceptions, Uni plans, and Attendance Report. A malformed, uppercase,
 * numeric, or unknown public_id is ignored (null), so the page shows everyone.
 */
export function groupFilter<T extends { publicId: string }>(
  value: string | string[] | undefined,
  groups: readonly T[],
): T | null {
  const wanted = parsePublicId(firstParam(value));
  return wanted === null ? null : (groups.find((g) => g.publicId === wanted) ?? null);
}
