// The Roll call poll's answer (GET /api/attendance/roll-calls/[id]) against the local stack: the
// page's access rule without its redirects, and RLS deciding which Roll call a caller reads.
import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, inject, test } from "vitest";
import { backdateRollCalls } from "@/integration/backdate";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import type { Database } from "@/lib/database.types";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import { rollCallPollResponse } from "@/modules/attendance/poll-server";
import * as rollCalls from "@/modules/attendance/roll-calls";
import * as workingOn from "@/modules/attendance/working-on";
import en from "@/locales/en/messages.json";

const fx = setupFixtures();
const { t } = createI18n(localeSettings("en"), en);

let staff: UserClient;
let taker: UserClient;
let staffId: string;
let takerId: string;
let open: { id: number; publicId: string };
/** Saved yesterday: staff read it, a Roll call taker doesn't (only today's). */
let saved: { id: number; publicId: string };

beforeAll(async () => {
  const [ada, takerStudent] = await Promise.all([fx.student({ firstName: "Ada" }), fx.student({ firstName: "Taker" })]);
  const [staffUser, takerUser] = await Promise.all([fx.staff(), fx.rollCallTaker(takerStudent.id)]);
  [staffId, takerId] = [staffUser.id, takerUser.id];
  await Promise.all([named(staffId, "Selin Staff"), named(takerId, "Tuna Taker")]);
  [staff, taker] = await Promise.all([signIn(staffUser), signIn(takerUser)]);
  const title = await fx.rollCallTitle("Poll test");
  const start = () => rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
  [open, saved] = await Promise.all([start(), start()]);
  await rollCalls.save(staff, saved.id);
  backdateRollCalls({ [saved.id]: new Date(Date.now() - 24 * 3600_000).toISOString() });
});

const named = async (userId: string, fullName: string) =>
  fx.db.from("profiles").update({ full_name: fullName }).eq("id", userId).throwOnError();

const answer = async (client: UserClient, publicId: string, options?: { editing?: boolean }) => {
  const res = await rollCallPollResponse(client, publicId, options);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return { status: res.status, body: await res.json() };
};

describe("rollCallPollResponse", () => {
  test("answers staff and a Roll call taker with the Roll call as the page reads it", async () => {
    for (const client of [staff, taker]) {
      expect(await answer(client, open.publicId)).toEqual({
        status: 200,
        body: {
          rollCall: JSON.parse(JSON.stringify(await rollCalls.readByPublicId(client, open.publicId))),
          workingOn: expect.any(Array),
        },
      });
    }
  });

  test("answers 404 for a Roll call the caller may not read, or none", async () => {
    expect((await answer(staff, saved.publicId)).status).toBe(200);
    expect(await answer(taker, saved.publicId)).toEqual({ status: 404, body: { error: "Not found" } });
    expect((await answer(staff, "000000")).status).toBe(404);
    expect((await answer(staff, "not a public id")).status).toBe(404);
  });

  test("answers 401 signed out, and 403 to Users who can't take Roll calls", async () => {
    const { url, publishableKey } = inject("supabase");
    const anon = createClient<Database>(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const plainStudent = await fx.student({ firstName: "Plain" });
    const withdrawnStudent = await fx.student({ firstName: "Withdrawn" });
    const withdrawnAccount = await fx.rollCallTaker(withdrawnStudent.id);
    await fx.db.from("profiles").update({ roll_call_taker: false }).eq("id", withdrawnAccount.id).throwOnError();
    const [pending, plain, withdrawn] = await Promise.all([
      fx.pendingUser().then(signIn),
      fx.studentAccount(plainStudent.id).then(signIn),
      signIn(withdrawnAccount),
    ]);

    expect(await answer(anon, open.publicId)).toEqual({ status: 401, body: { error: "Unauthorized" } });
    for (const client of [pending, plain, withdrawn]) {
      expect(await answer(client, open.publicId)).toEqual({ status: 403, body: { error: "Forbidden" } });
    }
  });
});

describe("rollCallPollResponse: Working on", () => {
  const namedIn = async (client: UserClient, publicId: string, options?: { editing?: boolean }) =>
    (await answer(client, publicId, options)).body.workingOn as { userId: string; name: string }[];

  /** Moves `userId`'s last poll of `rollCallId` back `seconds`, as if they left then. */
  const leftAgo = (rollCallId: number, userId: string, seconds: number) =>
    fx.db
      .from("roll_call_working_on")
      .update({ last_seen_at: new Date(Date.now() - seconds * 1000).toISOString() })
      .eq("roll_call_id", rollCallId)
      .eq("user_id", userId)
      .throwOnError();

  test("a poll of an open Roll call records the caller, and the others' polls name them, never the caller", async () => {
    const title = await fx.rollCallTitle("Working on");
    const ada = await fx.student({ firstName: "Ada" });
    const rc = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });

    expect(await namedIn(staff, rc.publicId)).toEqual([]);
    expect(await namedIn(taker, rc.publicId)).toEqual([{ userId: staffId, name: "Selin Staff" }]);
    expect(await namedIn(staff, rc.publicId)).toEqual([{ userId: takerId, name: "Tuna Taker" }]);
  });

  test("someone drops off about 30 seconds after their last poll", async () => {
    const title = await fx.rollCallTitle("Working on drop-off");
    const ada = await fx.student({ firstName: "Ada" });
    const rc = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await answer(staff, rc.publicId);

    await leftAgo(rc.id, staffId, 20);
    expect(await namedIn(taker, rc.publicId)).toEqual([{ userId: staffId, name: "Selin Staff" }]);
    await leftAgo(rc.id, staffId, 31);
    expect(await namedIn(taker, rc.publicId)).toEqual([]);
  });

  test("a saved Roll call records the caller only under Edit", async () => {
    const title = await fx.rollCallTitle("Working on saved");
    const ada = await fx.student({ firstName: "Ada" });
    const rc = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await rollCalls.save(staff, rc.id);
    const other = await signIn(await fx.staff());

    await answer(staff, rc.publicId);
    expect(await namedIn(other, rc.publicId)).toEqual([]);
    await answer(staff, rc.publicId, { editing: true });
    expect(await namedIn(other, rc.publicId)).toEqual([{ userId: staffId, name: "Selin Staff" }]);
  });

  test("a User who can't read the Roll call is never recorded, and learns nothing of it", async () => {
    const elsewhere = await fx.facility({ name: "Working on elsewhere", isActive: true });
    const outsider = await signIn(await fx.staff(elsewhere.id));
    const title = await fx.rollCallTitle("Working on private");
    const ada = await fx.student({ firstName: "Ada" });
    const rc = await rollCalls.start(staff, t, { titleId: title.id, scope: { kind: "selection" }, studentIds: [ada.id] });
    await answer(staff, rc.publicId);

    expect(await answer(outsider, rc.publicId)).toEqual({ status: 404, body: { error: "Not found" } });
    expect(await namedIn(staff, rc.publicId)).toEqual([]);
    expect(await workingOn.read(outsider, [rc.id])).toEqual(new Map());
  });
});
