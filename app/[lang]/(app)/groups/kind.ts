import type { Database } from "@/lib/database.types";

/**
 * Groups and Clubs share one model (docs/adr/0001-clubs-share-the-group-model.md); the Group pages
 * and their actions take the kind they show. Every query on `groups` filters by it, so a Club
 * opened through a Group route (or the other way round) is not found.
 */
export type GroupKind = Database["public"]["Enums"]["group_kind"];

/** Where each kind's pages live and the message namespace for the strings that name the kind. */
export const KIND = {
  group: { path: "/groups", ns: "groups", nav: "nav.groups" },
  club: { path: "/clubs", ns: "clubs", nav: "nav.clubs" },
} as const satisfies Record<GroupKind, { path: string; ns: string; nav: string }>;
