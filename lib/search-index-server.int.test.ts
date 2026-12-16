// The staff search palette's index (GET /api/search-index) against the local stack: requireStaff's
// rule without its redirects, and the Roster's own reads behind it.
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, inject, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import type { Database } from "@/lib/database.types";
import * as groups from "@/lib/groups";
import { searchIndexResponse } from "@/lib/search-index-server";
import * as students from "@/lib/students";

const fx = setupFixtures();

let active: { public_id: string; first_name: string; last_name: string };
let inactive: { public_id: string };
let group: { public_id: string; name: string };
let club: { public_id: string; name: string };

beforeAll(async () => {
  [active, inactive] = await Promise.all([
    fx.student({ firstName: "Findable" }),
    fx.student({ firstName: "Withdrawn", isActive: false }),
  ]);
  [group, club] = await Promise.all([fx.group("Search owls"), fx.club("Search chess")]);
});

const answer = async (client: UserClient) => {
  const res = await searchIndexResponse(client);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return { status: res.status, body: await res.json() };
};

describe("searchIndexResponse", () => {
  test.each([
    ["staff", () => fx.staff()],
    ["an admin", () => fx.facilityAdmin()],
  ])("answers %s with every active Student and every Group and Club, as the Roster reads them", async (_who, user) => {
    const client = await signIn(await user());
    const { status, body } = await answer(client);

    expect(status).toBe(200);
    expect(body).toEqual({
      students: (await students.active(client, { groupId: null })).map((s) => ({
        publicId: s.publicId,
        firstName: s.firstName,
        lastName: s.lastName,
      })),
      groups: (await groups.getGroups(client)).map((g) => ({ publicId: g.publicId, name: g.name, kind: g.kind })),
    });
    expect(body.students).toContainEqual({ publicId: active.public_id, firstName: "Findable", lastName: active.last_name });
    expect(body.students.map((s: { publicId: string }) => s.publicId)).not.toContain(inactive.public_id);
    expect(body.groups).toEqual(
      expect.arrayContaining([
        { publicId: group.public_id, name: group.name, kind: "group" },
        { publicId: club.public_id, name: club.name, kind: "club" },
      ]),
    );
  });

  test("answers 401 signed out", async () => {
    const { url, publishableKey } = inject("supabase");
    const anon = createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });

    expect(await answer(anon)).toEqual({ status: 401, body: { error: "Unauthorized" } });
  });

  test.each([
    ["a pending user", () => fx.pendingUser()],
    ["a Student account", async () => fx.studentAccount((await fx.student({ firstName: "Own" })).id)],
    ["a Roll call taker", async () => fx.rollCallTaker((await fx.student({ firstName: "Taker" })).id)],
  ])("answers 403 to %s", async (_who, user) => {
    expect(await answer(await signIn(await user()))).toEqual({ status: 403, body: { error: "Forbidden" } });
  });
});
