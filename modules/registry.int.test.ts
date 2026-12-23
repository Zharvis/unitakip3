// The registry against the database: what one declares in code and the other allows must agree.
import { expect, test } from "vitest";
import { allowedGuestModules } from "@/integration/guest-modules";
import { guestModules } from "@/modules/registry";

/** Allowed by the database before its Module exists; take it out when Laundry booking ships. */
const AHEAD_OF_THEIR_MODULE = ["laundry"];

test("the database allows Module access to exactly the Modules that support Guests", () => {
  const supported = new Set([...guestModules.map((m) => m.id), ...AHEAD_OF_THEIR_MODULE]);
  expect(allowedGuestModules().toSorted()).toEqual([...supported].toSorted());
});
