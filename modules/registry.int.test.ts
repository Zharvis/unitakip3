// The registry against the database: what one declares in code and the other allows must agree.
import { expect, test } from "vitest";
import { psql } from "@/integration/psql";
import { guestModules } from "@/modules/registry";

/** Allowed by the database before its Module exists; take it out when Laundry booking ships. */
const AHEAD_OF_THEIR_MODULE = ["laundry"];

test("the database allows Module access to exactly the Modules that support Guests", () => {
  // The check constraint on module_access.module_id: CHECK (module_id = ANY (ARRAY['laundry'::text, …])).
  const constraint = psql(
    "select pg_get_constraintdef(oid) from pg_constraint where conname = 'module_access_supports_guests' and conrelid = 'public.module_access'::regclass",
  );
  const allowed = [...constraint.matchAll(/'([^']+)'/g)].map(([, id]) => id);

  expect(allowed.toSorted()).toEqual([...new Set([...guestModules.map((m) => m.id), ...AHEAD_OF_THEIR_MODULE])].toSorted());
});
