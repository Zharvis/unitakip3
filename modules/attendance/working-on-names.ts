// Working on (docs/CONTEXT.md) as screens show it: who, and the names to list in order. Client-safe
// (no server-only import), for server and client components alike; ./working-on.ts reads it.

/** Someone Working on a Roll call (docs/CONTEXT.md), as a poll or a list names them. */
export type WorkingOn = { userId: string; name: string };

/**
 * The names to show for the others Working on a Roll call (or on any of several: each person
 * once), in `compare` order (the locale's `f.compare`), for joining with `f.list`. An account
 * without a name is left out.
 */
export function namesWorkingOn(people: readonly WorkingOn[], compare: (a: string, b: string) => number): string[] {
  return [...new Map(people.map((p) => [p.userId, p.name.trim()])).values()]
    .filter((name) => name !== "")
    .sort(compare);
}
