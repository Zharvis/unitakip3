// What staff Home's parts (lib/staff-home.ts) and a Student account's (lib/student-home.ts) share:
// a part loads its data first (testable without a DOM), then renders that data in a Server
// Component; a part with nothing to show loads null and renders nothing.
import { createElement, type ReactNode } from "react";

/** A part's loaded data, and its view of that data. */
export type LoadedHomePart = { data: unknown; view: ReactNode };

/**
 * The `load` of a part defined from a data read and a view (a Server Component) of that data, so
 * the data can be tested on its own. `load` resolving null hides the part.
 */
export function loadedPart<C, D>({
  load,
  Part,
}: {
  load(ctx: C): Promise<D | null>;
  Part(props: { data: D; ctx: C }): ReactNode | Promise<ReactNode>;
}): (ctx: C) => Promise<LoadedHomePart | null> {
  return async (ctx) => {
    const data = await load(ctx);
    return data === null ? null : { data, view: createElement(Part, { data, ctx }) };
  };
}

/** `parts` by `order`. The sort is stable, so equal orders keep the registry's Module order. */
export function inOrder<P extends { order: number }>(parts: readonly P[]): P[] {
  return [...parts].sort((a, b) => a.order - b.order);
}
