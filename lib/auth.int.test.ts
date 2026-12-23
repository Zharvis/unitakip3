// The page and Server Action checks of lib/auth.ts, called as a page calls them: the request's
// Supabase client is a really signed-in one, and leaving is Next's own redirect.
import { beforeAll, describe, expect, test, vi } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import {
  requireActiveUser,
  requireFacilityAdmin,
  requireGuest,
  requireGuestModule,
  requireRollCallAccess,
  requireStaff,
  requireStudent,
  requireUser,
  resolveActiveViewer,
} from "@/lib/auth";

const request = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("next/headers", () => ({ cookies: async () => ({}) }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {} }));
vi.mock("@/utils/supabase/server", () => ({ createClient: () => request.client }));

const fx = setupFixtures();

let clients: Record<
  "guest" | "paused" | "inactiveGuest" | "staff" | "facilityAdmin" | "student" | "pending" | "systemAdmin" | "signedOut",
  UserClient
>;

beforeAll(async () => {
  const inactive = await fx.facility({ isActive: false });
  const student = await fx.student();
  const signedOut = await signIn(await fx.staff());
  await signedOut.auth.signOut();
  const [guest, paused, inactiveGuest, staff, facilityAdmin, account, pending, systemAdmin] = await Promise.all(
    [
      fx.guest(),
      fx.guest([]),
      fx.guest(["laundry"], inactive.id),
      fx.staff(),
      fx.facilityAdmin(),
      fx.studentAccount(student.id),
      fx.pendingUser(),
      fx.systemAdmin(),
    ].map((user) => user.then(signIn)),
  );
  clients = { guest, paused, inactiveGuest, staff, facilityAdmin, student: account, pending, systemAdmin, signedOut };
});

/** Where `check` sends the User signed in on `client`, or "stays". */
async function outcome(client: UserClient, check: () => Promise<unknown>): Promise<string> {
  request.client = client;
  try {
    await check();
    return "stays";
  } catch (error) {
    const digest = (error as { digest?: string }).digest;
    if (!digest?.startsWith("NEXT_REDIRECT")) throw error;
    return digest.split(";")[2];
  }
}

const outcomes = async (check: () => Promise<unknown>) => {
  const result: Record<string, string> = {};
  for (const [name, client] of Object.entries(clients)) result[name] = await outcome(client, check);
  return result;
};

/** Who isn't a Guest with access goes to their own landing page ("/" is turned into it by the proxy). */
const OTHERS_LEAVE = {
  paused: "/waiting",
  inactiveGuest: "/waiting",
  staff: "/",
  facilityAdmin: "/",
  student: "/",
  pending: "/waiting",
  systemAdmin: "/system",
  signedOut: "/login",
};

describe("Guest access checks", () => {
  test("requireGuest lets in only a Guest with any Module, in an active Facility", async () => {
    expect(await outcomes(requireGuest)).toEqual({ guest: "stays", ...OTHERS_LEAVE });
  });

  test("requireGuestModule lets in only a Guest with that Module", async () => {
    expect(await outcomes(() => requireGuestModule("laundry"))).toEqual({ guest: "stays", ...OTHERS_LEAVE });
    expect(await outcome(clients.guest, () => requireGuestModule("schedules"))).toBe("/");
  });

  test("staff, Student and Roll call pages send a Guest to their own landing page", async () => {
    for (const check of [requireStaff, requireFacilityAdmin, requireStudent, requireRollCallAccess]) {
      expect(await outcome(clients.guest, check), check.name).toBe("/");
      expect(await outcome(clients.paused, check), check.name).toBe("/waiting");
    }
  });

  test("a Guest is an active User only with a Module", async () => {
    request.client = clients.guest;
    expect((await requireActiveUser()).user.role).toBe("guest");
    expect((await resolveActiveViewer(clients.guest)).status).toBe("ok");

    request.client = clients.paused;
    await expect(requireActiveUser()).rejects.toMatchObject({ key: "errors.forbidden" });
    expect((await resolveActiveViewer(clients.paused)).status).toBe("forbidden");
  });
});

test("the signed-in User carries their Module access, empty for every other role", async () => {
  const access: Record<string, readonly string[]> = {};
  for (const name of ["guest", "paused", "staff", "facilityAdmin", "student", "pending", "systemAdmin"] as const) {
    request.client = clients[name];
    access[name] = (await requireUser()).user.moduleAccess;
  }
  expect(access).toEqual({
    guest: ["laundry"],
    paused: [],
    staff: [],
    facilityAdmin: [],
    student: [],
    pending: [],
    systemAdmin: [],
  });
});
