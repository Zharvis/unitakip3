import { afterAll, beforeAll } from "vitest";
import { psql } from "./psql";

/**
 * Lets a test file give Guests access to the made-up Module `id`, beside those the database allows,
 * for tests that need a Guest with two Modules while fewer support Guests. Call it before
 * `setupFixtures()`: after-hooks run in reverse, so the fixtures' Guests are gone before the id is
 * refused again.
 */
export function allowGuestModule(id: string) {
  const allowed = () =>
    [
      ...psql(
        "select pg_get_constraintdef(oid) from pg_constraint where conname = 'module_access_supports_guests' and conrelid = 'public.module_access'::regclass",
      ).matchAll(/'([^']+)'/g),
    ].map(([, found]) => found);
  const set = (ids: readonly string[]) =>
    psql(
      `alter table public.module_access drop constraint module_access_supports_guests,
         add constraint module_access_supports_guests check (module_id in (${ids.map((i) => `'${i}'`).join(", ")}))`,
    );
  // Without `id` first: a run that was killed may have left it.
  const others = () => allowed().filter((i) => i !== id);

  beforeAll(() => {
    set([...others(), id]);
  });
  afterAll(() => {
    set(others());
  });
}
