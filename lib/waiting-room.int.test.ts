import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import { joinFacilityByCode as joinAs, leaveFacility } from "@/lib/waiting-room";

const fx = setupFixtures();

let activeFacA: { id: number; name: string; join_code: string };
let activeFacB: { id: number; name: string; join_code: string };
let inactiveFac: { id: number; name: string; join_code: string };

beforeAll(async () => {
  [activeFacA, activeFacB, inactiveFac] = await Promise.all([
    fx.facility({ name: "Oak House", isActive: true }),
    fx.facility({ name: "Maple House", isActive: true }),
    fx.facility({ name: "Pine House", isActive: false }),
  ]);
});

// Clients signed in as fixture Users, keyed back to who they are for `joinFacilityByCode`'s `who`.
const whoByClient = new WeakMap<UserClient, TestUser>();
async function signInAs(user: TestUser): Promise<UserClient> {
  const client = await signIn(user);
  whoByClient.set(client, user);
  return client;
}
const joinFacilityByCode = (client: UserClient, code: string) => {
  const user = whoByClient.get(client)!;
  return joinAs(client, code, { id: user.id, email: user.email, fullName: "Waiting Wanda" });
};

async function expectUserError(promise: Promise<unknown>, key: string) {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(UserError);
  expect((caught as UserError).key).toBe(key);
}

describe("joinFacilityByCode", () => {
  test("joins an active Facility case-insensitively and ignores spaces and hyphens, then leaves and joins another", async () => {
    const client = await signInAs(await fx.unassignedPendingUser());
    const spaced = `  ${activeFacA.join_code.slice(0, 4).toLowerCase()} - ${activeFacA.join_code.slice(4).toLowerCase()} `;

    const joined = await joinFacilityByCode(client, spaced);
    expect(joined).toEqual({ facilityId: activeFacA.id, facilityName: activeFacA.name });

    const { data: fac } = await client.from("facilities").select("id, name, is_active").single();
    expect(fac).toEqual({ id: activeFacA.id, name: activeFacA.name, is_active: true });

    // Leaving clears facility_id so the pending user can join a different Facility.
    await leaveFacility(client);
    const { data: none } = await client.from("facilities").select("id");
    expect(none).toEqual([]);

    const joinedB = await joinFacilityByCode(client, activeFacB.join_code.toLowerCase());
    expect(joinedB).toEqual({ facilityId: activeFacB.id, facilityName: activeFacB.name });
  });

  test("tells the Facility's admins that a User is waiting, in their inbox, linked to the Users page", async () => {
    const fac = await fx.facility({ name: "Cedar House", isActive: true });
    const [admin1, admin2, staff] = await Promise.all([
      fx.facilityAdmin(fac.id),
      fx.facilityAdmin(fac.id),
      fx.staff(fac.id),
    ]);
    const waiting = await fx.unassignedPendingUser();
    await joinFacilityByCode(await signInAs(waiting), fac.join_code);

    const { data: rows } = await fx.db
      .from("notifications")
      .select("user_id, module, kind, params, link, settle_key")
      .eq("settle_key", `user-waiting:${waiting.id}`);
    expect(rows?.map((r) => r.user_id).sort()).toEqual([admin1.id, admin2.id].sort());
    expect(rows?.map((r) => r.user_id)).not.toContain(staff.id);
    expect(rows?.[0]).toMatchObject({
      module: "core",
      kind: "user_waiting",
      params: { name: "Waiting Wanda", email: waiting.email },
      link: "/administration/users",
    });
  });

  test("rejects malformed, nonexistent, and inactive Facility codes with the exact same generic error and rate-limits after 5 attempts", async () => {
    const client = await signInAs(await fx.unassignedPendingUser());
    const invalidInputs = [
      "bad",
      "I1234567",
      "0000ZZZZ",
      inactiveFac.join_code,
      "",
    ];

    for (const code of invalidInputs) {
      await expectUserError(joinFacilityByCode(client, code), "errors.invalidFacilityCode");
    }

    // 6th attempt is rejected with rate-limit error even with a valid active code.
    await expectUserError(joinFacilityByCode(client, activeFacA.join_code), "errors.facilityCodeRateLimit");
  });

  test("code rotation does not disrupt already-joined pending users; old code stops working, new code works", async () => {
    const fac = await fx.facility({ name: "Birch House", isActive: true });
    const oldCode = fac.join_code;
    const newCode = oldCode === "23456789" ? "98765432" : "23456789";

    const joinedUser = await signInAs(await fx.unassignedPendingUser());
    await joinFacilityByCode(joinedUser, oldCode);

    // Rotate join_code via service role.
    const { error: rotateErr } = await fx.db.from("facilities").update({ join_code: newCode }).eq("id", fac.id);
    expect(rotateErr).toBeNull();

    // Existing pending user stays attached to Birch House.
    const { data: existingFac } = await joinedUser.from("facilities").select("id, name").single();
    expect(existingFac).toEqual({ id: fac.id, name: fac.name });

    // New unassigned pending user cannot use the old code, but can use the new code.
    const newcomer = await signInAs(await fx.unassignedPendingUser());
    await expectUserError(joinFacilityByCode(newcomer, oldCode), "errors.invalidFacilityCode");
    expect(await joinFacilityByCode(newcomer, newCode)).toEqual({ facilityId: fac.id, facilityName: fac.name });
  });

  test("refuses approved users and already-attached pending users", async () => {
    const student = await fx.student({ firstName: "Wait", lastName: "Student", facilityId: activeFacA.id });
    const approved: UserClient[] = await Promise.all([
      fx.studentAccount(student.id, activeFacA.id).then(signInAs),
      fx.staff(activeFacA.id).then(signInAs),
      fx.facilityAdmin(activeFacA.id).then(signInAs),
      fx.systemAdmin().then(signInAs),
    ]);
    for (const client of approved) {
      await expectUserError(joinFacilityByCode(client, activeFacB.join_code), "errors.forbidden");
    }

    const attachedPending = await signInAs(await fx.pendingUser(activeFacA.id));
    await expectUserError(joinFacilityByCode(attachedPending, activeFacB.join_code), "errors.forbidden");
  });
});

describe("leaveFacility", () => {
  test("allows pending users on active or inactive Facilities to leave, and refuses approved users", async () => {
    const pendingInactive = await signIn(await fx.pendingUser(inactiveFac.id));
    await leaveFacility(pendingInactive);
    expect((await pendingInactive.from("facilities").select("id")).data).toEqual([]);

    const student = await fx.student({ firstName: "Leave", lastName: "Student", facilityId: activeFacA.id });
    const approved: UserClient[] = await Promise.all([
      fx.studentAccount(student.id, activeFacA.id).then(signIn),
      fx.staff(activeFacA.id).then(signIn),
      fx.facilityAdmin(activeFacA.id).then(signIn),
      fx.systemAdmin().then(signIn),
    ]);
    for (const client of approved) {
      await expectUserError(leaveFacility(client), "errors.forbidden");
    }
  });
});
