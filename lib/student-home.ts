// What a part of a Student account's Home is (ADR 0012): Modules contribute parts through the
// Module registry, and the Core's Home page lays them out without knowing any Module. Each part
// loads its data first (testable without a DOM), then renders that data; a part with nothing to
// show loads null and renders nothing.
import { createElement, type ReactNode } from "react";
import type { User } from "@/lib/auth";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";

/**
 * Where a part sits: the main column (open Roll calls, pinned Announcements, today, tomorrow) or
 * the side column (Duties, My attendance), which stacks after the main one on a phone.
 */
export type StudentHomeColumn = "main" | "side";

/** What a part is read with: the signed-in Student account, its Student, and the moment of the request. */
export type StudentHomeContext = {
  supabase: Supabase;
  i18n: I18n;
  viewer: User;
  studentId: number;
  now: Date;
};

/** A part's loaded data, and its view of that data. */
export type LoadedStudentHomePart = { data: unknown; view: ReactNode };

/**
 * One part of a Student account's Home. `order` places it within its column, across Modules:
 * main 10 open Roll calls, 20 pinned Announcements, 30 today, 40 tomorrow; side 10 Duties,
 * 20 My attendance.
 */
export type StudentHomePart = {
  id: string;
  column: StudentHomeColumn;
  order: number;
  /** The part for `ctx`, or null when it has nothing to show. */
  load(ctx: StudentHomeContext): Promise<LoadedStudentHomePart | null>;
};

/**
 * Defines a part from a data read and a view (a Server Component) of that data, so the data can be
 * tested on its own. `load` resolving null hides the part.
 */
export function studentHomePart<D>({
  load,
  Part,
  ...place
}: Omit<StudentHomePart, "load"> & {
  load(ctx: StudentHomeContext): Promise<D | null>;
  Part(props: { data: D; ctx: StudentHomeContext }): ReactNode | Promise<ReactNode>;
}): StudentHomePart {
  return {
    ...place,
    async load(ctx) {
      const data = await load(ctx);
      return data === null ? null : { data, view: createElement(Part, { data, ctx }) };
    },
  };
}

/** `parts` in page order: the main column's, then the side column's, each by `order`. */
export function inPageOrder<P extends Pick<StudentHomePart, "column" | "order">>(parts: readonly P[]): P[] {
  const rank = (p: P) => (p.column === "main" ? 0 : 1);
  return [...parts].sort((a, b) => rank(a) - rank(b) || a.order - b.order);
}
