// What a part of staff Home is (ADR 0012, ADR 0016): Modules contribute parts through the Module
// registry, and the Core's Home page lays them out without knowing any Module. The same pattern
// as a Student account's Home (lib/student-home.ts), but one column: parts stack by `order`. Each
// part loads its data first (testable without a DOM), then renders that data; a part with nothing
// to show loads null and renders nothing.
import { createElement, type ReactNode } from "react";
import type { User } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";

/** What a part is read with: the signed-in staff member and the moment of the request. */
export type StaffHomeContext = { supabase: Supabase; i18n: I18n; viewer: User; now: Date };

/** A part's loaded data, and its view of that data. */
export type LoadedStaffHomePart = { data: unknown; view: ReactNode };

/** One part of staff Home. `order` places it across Modules; the parts' orders are listed in docs/module-conventions.md. */
export type StaffHomePart = {
  id: string;
  order: number;
  /** The part for `ctx`, or null when it has nothing to show. */
  load(ctx: StaffHomeContext): Promise<LoadedStaffHomePart | null>;
};

/**
 * Defines a part from a data read and a view (a Server Component) of that data, so the data can be
 * tested on its own. `load` resolving null hides the part.
 */
export function staffHomePart<D>({
  load,
  Part,
  ...place
}: Omit<StaffHomePart, "load"> & {
  load(ctx: StaffHomeContext): Promise<D | null>;
  Part(props: { data: D; ctx: StaffHomeContext }): ReactNode | Promise<ReactNode>;
}): StaffHomePart {
  return {
    ...place,
    async load(ctx) {
      const data = await load(ctx);
      return data === null ? null : { data, view: createElement(Part, { data, ctx }) };
    },
  };
}

/** `parts` in page order, by `order`. */
export function inOrder<P extends Pick<StaffHomePart, "order">>(parts: readonly P[]): P[] {
  return [...parts].sort((a, b) => a.order - b.order);
}

/** One chip of the needs-attention row: something waiting, with its count and the page that handles it. */
export type AttentionItem = {
  id: string;
  /** The chip's text, already translated and counted ("2 open Roll calls"). */
  label: string;
  href: string;
  count: number;
};

/** Where the admin's pending Users are handled. */
export const PENDING_USERS_HREF = "/administration/users";

/**
 * The needs-attention row: the Modules' items that have something waiting (in Module order), then
 * pending Users for admins only. Empty when nothing waits, which hides the row.
 */
export function needsAttention(
  moduleItems: readonly AttentionItem[],
  { pendingUsers, isAdmin }: { pendingUsers: { count: number; label: string }; isAdmin: boolean },
): AttentionItem[] {
  const users: AttentionItem[] = isAdmin
    ? [{ id: "pendingUsers", label: pendingUsers.label, href: PENDING_USERS_HREF, count: pendingUsers.count }]
    : [];
  return [...moduleItems, ...users].filter((i) => i.count > 0);
}
