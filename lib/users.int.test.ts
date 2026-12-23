// Admin User and role management through lib/users.ts against the local Supabase stack:
// listForAdmin, countPending, setRoles (partial-batch progress, SQLSTATEs, RLS, Guests' Module access),
// setGuestName and removePendingFromFacility.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { setupFixtures, signIn, waitingAs, type TestUser, type UserClient } from "@/integration/fixtures";
import { homePath, isRollCallTaker, linkedStudentId, readLandingInput } from "@/lib/access";
import { UserError } from "@/lib/action";
import * as users from "@/lib/users";
import { joinFacilityByCode } from "@/lib/waiting-room";

const fx = setupFixtures();

let adminUser: TestUser;
let admin: UserClient;
let staff: UserClient;

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

beforeAll(async () => {
  adminUser = await fx.facilityAdmin();
  admin = await signIn(adminUser);
  staff = await signIn(await fx.staff());
});

describe("listForAdmin and countPending", () => {
  it("lists Users with linked Students, free active Students, and unambiguous link suggestions", async () => {
    const activeFree = await fx.student({ firstName: "Zeynep", lastName: "Arslan" });
    const activeLinked = await fx.student({ firstName: "Deniz", lastName: "Demir" });
    const inactive = await fx.student({ firstName: "Ege", lastName: "Yilmaz", isActive: false });

    const linkedUser = await fx.studentAccount(activeLinked.id);
    const pendingMatch = await fx.pendingUser();
    await fx.db
      .from("profiles")
      .update({ full_name: `${activeFree.first_name} ${activeFree.last_name}` })
      .eq("id", pendingMatch.id);

    const overview = await users.listForAdmin(admin);

    const unlinkedIds = new Set(overview.unlinkedStudents.map((s) => s.id));
    expect(unlinkedIds.has(activeFree.id)).toBe(true);
    expect(unlinkedIds.has(activeLinked.id)).toBe(false);
    expect(unlinkedIds.has(inactive.id)).toBe(false);

    const linkedRow = overview.profiles.find((p) => p.id === linkedUser.id);
    expect(linkedRow?.role).toBe("student");
    expect(linkedRow?.studentId).toBe(activeLinked.id);
    expect(linkedRow?.student?.id).toBe(activeLinked.id);

    const matchRow = overview.profiles.find((p) => p.id === pendingMatch.id);
    expect(matchRow?.role).toBe("pending");
    expect(matchRow?.suggestedStudent?.id).toBe(activeFree.id);
  });

  it("counts pending Users accurately as new pending sign-ups arrive", async () => {
    const before = await users.countPending(admin);
    await fx.pendingUser();
    expect(await users.countPending(admin)).toBe(before + 1);
  });
});

describe("setRoles", () => {
  it("approves pending Users, links a Student account, and clears the link on revoke", async () => {
    const target = await fx.pendingUser();
    const student = await fx.student({ firstName: "Ada", lastName: "Lovelace" });

    const approved = await users.setRoles(admin, adminUser.id, [{ id: target.id, role: "staff", studentId: null }]);
    expect(approved).toEqual({ done: [target.id] });

    const linked = await users.setRoles(admin, adminUser.id, [{ id: target.id, role: "student", studentId: student.id }]);
    expect(linked).toEqual({ done: [target.id] });

    const { data: afterLink } = await fx.db.from("profiles").select("role, student_id").eq("id", target.id).single();
    expect(afterLink).toEqual({ role: "student", student_id: student.id });

    const revoked = await users.setRoles(admin, adminUser.id, [{ id: target.id, role: "pending", studentId: null }]);
    expect(revoked).toEqual({ done: [target.id] });

    const { data: afterRevoke } = await fx.db.from("profiles").select("role, student_id").eq("id", target.id).single();
    expect(afterRevoke).toEqual({ role: "pending", student_id: null });
  });

  it("stops mid-batch on a duplicate Student link (23505) and reports partial done[]", async () => {
    const takenStudent = await fx.student({ firstName: "Taken", lastName: "Student" });
    await fx.studentAccount(takenStudent.id);

    const first = await fx.pendingUser();
    const second = await fx.pendingUser();
    const third = await fx.pendingUser();

    const res = await users.setRoles(admin, adminUser.id, [
      { id: first.id, role: "staff", studentId: null },
      { id: second.id, role: "student", studentId: takenStudent.id },
      { id: third.id, role: "staff", studentId: null },
    ]);

    expect(res.done).toEqual([first.id]);
    expect(res.error).toEqual(failsWith("errors.studentAlreadyLinked"));

    const { data: rows } = await fx.db.from("profiles").select("id, role").in("id", [first.id, second.id, third.id]);
    const roleById = new Map(rows?.map((r) => [r.id, r.role]));
    expect(roleById.get(first.id)).toBe("staff");
    expect(roleById.get(second.id)).toBe("pending");
    expect(roleById.get(third.id)).toBe("pending");
  });

  it("rejects linking an inactive Student (23514)", async () => {
    const inactive = await fx.student({ firstName: "Inactive", lastName: "Student", isActive: false });
    const target = await fx.pendingUser();

    const res = await users.setRoles(admin, adminUser.id, [{ id: target.id, role: "student", studentId: inactive.id }]);
    expect(res.done).toEqual([]);
    expect(res.error).toEqual(failsWith("errors.studentInactive"));
  });

  it("rejects self-demotion before writing anything in the batch", async () => {
    const pending = await fx.pendingUser();

    const res = await users.setRoles(admin, adminUser.id, [
      { id: pending.id, role: "staff", studentId: null },
      { id: adminUser.id, role: "staff", studentId: null },
    ]);
    expect(res.done).toEqual([]);
    expect(res.error).toEqual(failsWith("errors.ownAdminRole"));

    const { data: row } = await fx.db.from("profiles").select("role").eq("id", pending.id).single();
    expect(row?.role).toBe("pending");
  });

  it("returns invalidSelection when the User is missing or RLS blocks a non-admin caller", async () => {
    const missingRes = await users.setRoles(admin, adminUser.id, [
      { id: randomUUID(), role: "staff", studentId: null },
    ]);
    expect(missingRes.done).toEqual([]);
    expect(missingRes.error).toEqual(failsWith("errors.invalidSelection"));

    const pending = await fx.pendingUser();
    const staffRes = await users.setRoles(staff, randomUUID(), [
      { id: pending.id, role: "staff", studentId: null },
    ]);
    expect(staffRes.done).toEqual([]);
    expect(staffRes.error).toEqual(failsWith("errors.invalidSelection"));

    const { data: row } = await fx.db.from("profiles").select("role").eq("id", pending.id).single();
    expect(row?.role).toBe("pending");
  });
});

describe("removePendingFromFacility", () => {
  it("clears facility_id for facility_admins while preserving auth account, and maps P0002, 55000, and 42501", async () => {
    const target = await fx.pendingUser();
    const otherFacility = await fx.facility({ name: "Transfer Target" });

    // Non-admin is refused (42501) and the pending User remains attached.
    await expect(users.removePendingFromFacility(staff, target.id)).rejects.toEqual(failsWith("errors.forbidden"));

    // Facility admin removes the pending User from their Facility without deleting auth/profile.
    await users.removePendingFromFacility(admin, target.id);
    const { data: profile } = await fx.db.from("profiles").select("role, facility_id").eq("id", target.id).single();
    expect(profile).toEqual({ role: "pending", facility_id: null });
    const { data: authUser } = await fx.db.auth.admin.getUserById(target.id);
    expect(authUser.user?.id).toBe(target.id);

    // The removed User can re-enter another Facility's code in the waiting room.
    const targetClient = await signIn(target);
    expect(await joinFacilityByCode(targetClient, otherFacility.join_code, waitingAs(target))).toEqual({
      facilityId: otherFacility.id,
      facilityName: otherFacility.name,
    });

    // Removing an already-removed User raises userAlreadyRemoved (P0002).
    await expect(users.removePendingFromFacility(admin, target.id)).rejects.toEqual(
      failsWith("errors.userAlreadyRemoved"),
    );

    // Removing a non-pending User raises userNotPendingInFacility (55000).
    const activeStaff = await fx.staff();
    await expect(users.removePendingFromFacility(admin, activeStaff.id)).rejects.toEqual(
      failsWith("errors.userNotPendingInFacility"),
    );

    // Malformed id fails validation before touching the database.
    await expect(users.removePendingFromFacility(admin, "not-a-uuid")).rejects.toEqual(
      failsWith("errors.invalidSelection"),
    );
  });
});

describe("per-Facility last-admin and no-self-demotion protection", () => {
  it("prevents demoting the last facility_admin of a Facility and blocks self-demotion even with a second admin", async () => {
    const [fac1, fac2] = await Promise.all([
      fx.facility({ name: "Guard Fac 1" }),
      fx.facility({ name: "Guard Fac 2" }),
    ]);
    const [fa1, fa1b] = await Promise.all([fx.facilityAdmin(fac1.id), fx.facilityAdmin(fac1.id)]);
    const fa2 = await fx.facilityAdmin(fac2.id);
    const [fa1Client, fa2Client] = await Promise.all([signIn(fa1), signIn(fa2)]);

    // Self-demotion blocked in DAL.
    const dalSelf = await users.setRoles(fa1Client, fa1.id, [{ id: fa1.id, role: "staff", studentId: null }]);
    expect(dalSelf.error).toEqual(failsWith("errors.ownAdminRole"));

    // Even if actorId check is bypassed, DB trigger blocks self-demotion when another admin exists (42501).
    const dbSelf = await users.setRoles(fa1Client, randomUUID(), [{ id: fa1.id, role: "staff", studentId: null }]);
    expect(dbSelf.error).toEqual(failsWith("errors.forbidden"));

    // Demoting the second admin succeeds while fa1 remains.
    expect(await users.setRoles(fa1Client, fa1.id, [{ id: fa1b.id, role: "staff", studentId: null }])).toEqual({
      done: [fa1b.id],
    });

    // Now fa1 is the sole facility_admin of fac1; DB trigger blocks demotion (P0001 -> lastAdmin)
    // even though fa2 is facility_admin of fac2.
    const lastInFac1 = await users.setRoles(fa1Client, randomUUID(), [{ id: fa1.id, role: "staff", studentId: null }]);
    expect(lastInFac1.error).toEqual(failsWith("errors.lastAdmin"));

    // Same for fa2 in fac2.
    const lastInFac2 = await users.setRoles(fa2Client, randomUUID(), [{ id: fa2.id, role: "staff", studentId: null }]);
    expect(lastInFac2.error).toEqual(failsWith("errors.lastAdmin"));
  });
});

describe("Guests and Module access", () => {
  const guestModules = ["laundry"];
  const asGuest = (id: string, modules: string[] = ["laundry"]) => ({ id, role: "guest", studentId: null, modules });
  /** The User's role and Module access, as the admin overview shows them. */
  const accessOf = async (id: string) => {
    const row = (await users.listForAdmin(admin)).profiles.find((p) => p.id === id);
    return row && { role: row.role, moduleAccess: row.moduleAccess };
  };
  const set = (...changes: unknown[]) => users.setRoles(admin, adminUser.id, changes, guestModules);

  it("approves a pending User as a Guest, who can then use the Module and still sees the waiting room", async () => {
    const target = await fx.pendingUser();
    const client = await signIn(target);
    expect((await client.rpc("has_module_access", { p_module: "laundry" })).data).toBe(false);

    expect(await set(asGuest(target.id))).toEqual({ done: [target.id] });
    expect(await accessOf(target.id)).toEqual({ role: "guest", moduleAccess: ["laundry"] });
    expect((await client.rpc("has_module_access", { p_module: "laundry" })).data).toBe(true);
    expect(homePath((await readLandingInput(client, target.id))!)).toBe("/guest");
  });

  it("refuses a new Guest without a Module, and a Module that doesn't support Guests", async () => {
    const target = await fx.pendingUser();
    expect(await set(asGuest(target.id, []))).toEqual({ done: [], error: failsWith("errors.pickGuestModule") });
    expect(await set(asGuest(target.id, ["schedules"]))).toEqual({ done: [], error: failsWith("errors.moduleNotForGuests") });
    // The database refuses it too, whatever the caller says supports Guests.
    expect(await users.setRoles(admin, adminUser.id, [asGuest(target.id, ["schedules"])], ["schedules"])).toEqual({
      done: [],
      error: failsWith("errors.moduleNotForGuests"),
    });
    // A caller that names no Modules can't make Guests.
    expect(await users.setRoles(admin, adminUser.id, [asGuest(target.id)])).toEqual({
      done: [],
      error: failsWith("errors.moduleNotForGuests"),
    });
    expect(await accessOf(target.id)).toEqual({ role: "pending", moduleAccess: [] });
  });

  it("clears and restores an existing Guest's Modules, and undoes removing access", async () => {
    const guest = await fx.guest();
    expect(await set(asGuest(guest.id, []))).toEqual({ done: [guest.id] });
    expect(await accessOf(guest.id)).toEqual({ role: "guest", moduleAccess: [] });
    expect(await set(asGuest(guest.id))).toEqual({ done: [guest.id] });

    expect(await set({ id: guest.id, role: "pending", studentId: null })).toEqual({ done: [guest.id] });
    expect(await accessOf(guest.id)).toEqual({ role: "pending", moduleAccess: [] });
    expect(await set(asGuest(guest.id))).toEqual({ done: [guest.id] });
    expect(await accessOf(guest.id)).toEqual({ role: "guest", moduleAccess: ["laundry"] });
  });

  it("brings back a Guest who had no Modules only as an explicit restore, by a Facility admin of the same Facility", async () => {
    const guest = await fx.guest([]);
    await set({ id: guest.id, role: "pending", studentId: null });
    expect(await set(asGuest(guest.id, []))).toEqual({ done: [], error: failsWith("errors.pickGuestModule") });

    const restore = { ...asGuest(guest.id, []), restore: true };
    const otherFacility = await fx.facility({ name: "Other" });
    for (const caller of [await fx.staff(), await fx.facilityAdmin(otherFacility.id)]) {
      const { done, error } = await users.setRoles(await signIn(caller), randomUUID(), [restore], guestModules);
      expect(done).toEqual([]);
      expect(error).toBeInstanceOf(UserError);
    }
    expect(await accessOf(guest.id)).toEqual({ role: "pending", moduleAccess: [] });

    expect(await set(restore)).toEqual({ done: [guest.id] });
    expect(await accessOf(guest.id)).toEqual({ role: "guest", moduleAccess: [] });
  });

  it("ends Module access when a Guest becomes Staff or a Student account, and unlinks a Student turned Guest", async () => {
    const guest = await fx.guest();
    await set({ id: guest.id, role: "staff", studentId: null });
    expect(await accessOf(guest.id)).toEqual({ role: "staff", moduleAccess: [] });

    const student = await fx.student({ firstName: "Former", lastName: "Boarder" });
    const account = await fx.studentAccount(student.id);
    await set(asGuest(account.id));
    expect(await accessOf(account.id)).toEqual({ role: "guest", moduleAccess: ["laundry"] });
    await set({ id: account.id, role: "student", studentId: student.id });
    expect(await accessOf(account.id)).toEqual({ role: "student", moduleAccess: [] });
  });

  it("changes role and Module access together for each User of a batch that stops halfway", async () => {
    const taken = await fx.student({ firstName: "Taken", lastName: "Boarder" });
    await fx.studentAccount(taken.id);
    const [approved, leaving, failing, untouched] = await Promise.all([
      fx.pendingUser(),
      fx.guest(),
      fx.guest(),
      fx.pendingUser(),
    ]);

    const res = await set(
      asGuest(approved.id),
      { id: leaving.id, role: "staff", studentId: null },
      { id: failing.id, role: "student", studentId: taken.id },
      asGuest(untouched.id),
    );
    expect(res).toEqual({ done: [approved.id, leaving.id], error: failsWith("errors.studentAlreadyLinked") });
    expect(await accessOf(approved.id)).toEqual({ role: "guest", moduleAccess: ["laundry"] });
    expect(await accessOf(leaving.id)).toEqual({ role: "staff", moduleAccess: [] });
    expect(await accessOf(failing.id)).toEqual({ role: "guest", moduleAccess: ["laundry"] });
    expect(await accessOf(untouched.id)).toEqual({ role: "pending", moduleAccess: [] });
  });

  it("refuses staff, Student accounts, Guests and Facility admins of another Facility", async () => {
    const guest = await fx.guest();
    const student = await fx.student({ firstName: "Curious", lastName: "Student" });
    const otherFacility = await fx.facility({ name: "Other" });
    const callers = await Promise.all(
      [fx.staff(), fx.studentAccount(student.id), fx.guest(), Promise.resolve(guest), fx.facilityAdmin(otherFacility.id)].map(
        async (account) => signIn(await account),
      ),
    );
    for (const client of callers) {
      for (const change of [asGuest(guest.id, []), { id: guest.id, role: "staff", studentId: null }]) {
        const { done, error } = await users.setRoles(client, randomUUID(), [change], guestModules);
        expect(done).toEqual([]);
        expect(error).toBeInstanceOf(UserError);
      }
      await expect(users.setGuestName(client, guest.id, "Someone Else")).rejects.toBeInstanceOf(UserError);
    }
    const row = (await users.listForAdmin(admin)).profiles.find((p) => p.id === guest.id);
    expect(row).toMatchObject({ role: "guest", moduleAccess: ["laundry"], fullName: "Test guest" });
  });

  it("corrects a Guest's name, which a later sign-in keeps, but not another role's", async () => {
    const guest = await fx.guest();
    const nameOf = async (id: string) => (await users.listForAdmin(admin)).profiles.find((p) => p.id === id)?.fullName;

    await users.setGuestName(admin, guest.id, "  Ayşe Yılmaz ");
    await signIn(guest);
    expect(await nameOf(guest.id)).toBe("Ayşe Yılmaz");

    await expect(users.setGuestName(admin, guest.id, "   ")).rejects.toEqual(failsWith("errors.nameRequired"));
    await expect(users.setGuestName(admin, guest.id, null)).rejects.toEqual(failsWith("errors.nameRequired"));
    const staffUser = await fx.staff();
    await expect(users.setGuestName(admin, staffUser.id, "New Name")).rejects.toEqual(failsWith("errors.userNotGuest"));
    await expect(users.setGuestName(admin, randomUUID(), "New Name")).rejects.toEqual(failsWith("errors.invalidSelection"));
    expect(await nameOf(guest.id)).toBe("Ayşe Yılmaz");
    expect(await nameOf(staffUser.id)).toBe("Test staff");
  });
});

describe("setRollCallTaker", () => {
  const takerOf = async (id: string) =>
    (await users.listForAdmin(admin)).profiles.find((p) => p.id === id)?.rollCallTaker;

  it("lets an admin grant and withdraw Roll call taker on a Student account, shown in the overview", async () => {
    const student = await fx.student({ firstName: "Taker", lastName: "Grant" });
    const account = await fx.studentAccount(student.id);
    expect(await takerOf(account.id)).toBe(false);

    await users.setRollCallTaker(admin, account.id, true);
    expect(await takerOf(account.id)).toBe(true);

    await users.setRollCallTaker(admin, account.id, false);
    expect(await takerOf(account.id)).toBe(false);
  });

  it("refuses staff and Student accounts, the taker included", async () => {
    const student = await fx.student({ firstName: "Taker", lastName: "Self" });
    const account = await fx.studentAccount(student.id);
    const self = await signIn(account);

    await expect(users.setRollCallTaker(staff, account.id, true)).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(users.setRollCallTaker(self, account.id, true)).rejects.toEqual(failsWith("errors.invalidSelection"));
    expect(await takerOf(account.id)).toBe(false);

    await users.setRollCallTaker(admin, account.id, true);
    await expect(users.setRollCallTaker(staff, account.id, false)).rejects.toEqual(failsWith("errors.invalidSelection"));
    await expect(users.setRollCallTaker(self, account.id, false)).rejects.toEqual(failsWith("errors.invalidSelection"));
    expect(await takerOf(account.id)).toBe(true);
  });

  it("refuses the grant on staff, admin, pending and unlinked accounts", async () => {
    const staffUser = await fx.staff();
    const pending = await fx.pendingUser();
    const unlinked = await fx.pendingUser();
    await fx.db.from("profiles").update({ role: "student" }).eq("id", unlinked.id);

    const inactive = await fx.student({ firstName: "Taker", lastName: "Inactive" });
    const inactiveAccount = await fx.studentAccount(inactive.id);
    await fx.db.from("students").update({ is_active: false }).eq("id", inactive.id);

    for (const id of [staffUser.id, adminUser.id, pending.id, unlinked.id, inactiveAccount.id]) {
      await expect(users.setRollCallTaker(admin, id, true)).rejects.toEqual(failsWith("errors.rollCallTakerNotStudent"));
      expect(await takerOf(id)).toBe(false);
    }
  });

  const grantedAccount = async (lastName: string) => {
    const student = await fx.student({ firstName: "Taker", lastName });
    const account = await fx.studentAccount(student.id);
    await users.setRollCallTaker(admin, account.id, true);
    return { student, account };
  };

  it("clears the grant when the role changes, the Student link changes or the Student is deleted", async () => {
    const promoted = await grantedAccount("Promoted");
    await users.setRoles(admin, adminUser.id, [{ id: promoted.account.id, role: "staff", studentId: null }]);
    await users.setRoles(admin, adminUser.id, [
      { id: promoted.account.id, role: "student", studentId: promoted.student.id },
    ]);
    expect(await takerOf(promoted.account.id)).toBe(false);

    const relinked = await grantedAccount("Relinked");
    const other = await fx.student({ firstName: "Other", lastName: "Student" });
    await users.setRoles(admin, adminUser.id, [{ id: relinked.account.id, role: "student", studentId: other.id }]);
    expect(await takerOf(relinked.account.id)).toBe(false);

    const unchanged = await grantedAccount("Unchanged");
    await users.setRoles(admin, adminUser.id, [
      { id: unchanged.account.id, role: "student", studentId: unchanged.student.id },
    ]);
    expect(await takerOf(unchanged.account.id)).toBe(true);

    const deleted = await grantedAccount("Deleted");
    await admin.from("students").delete().eq("id", deleted.student.id);
    expect(await takerOf(deleted.account.id)).toBe(false);
  });

  it("has no effect while the linked Student is inactive, and the account waits as before", async () => {
    const { student, account } = await grantedAccount("Deactivated");
    const taker = await signIn(account);
    expect(await isRollCallTaker(taker, "student")).toBe(true);

    await fx.db.from("students").update({ is_active: false }).eq("id", student.id);
    expect(await isRollCallTaker(taker, "student")).toBe(false);
    expect(homePath({ role: "student", studentId: await linkedStudentId(taker, "student"), facilityActive: true, moduleAccess: [] })).toBe("/waiting");

    await fx.db.from("students").update({ is_active: true }).eq("id", student.id);
    expect(await isRollCallTaker(taker, "student")).toBe(true);
  });

  it("sends no Notification when granting or withdrawing Roll call taker", async () => {
    const { account } = await grantedAccount("Notify");
    await users.setRollCallTaker(admin, account.id, false);

    const { data: notifications } = await fx.db.from("notifications").select("id").eq("user_id", account.id);
    expect(notifications).toEqual([]);
  });

  it("is never in effect for a plain Student account or staff", async () => {
    const student = await fx.student({ firstName: "Plain", lastName: "Student" });
    const plain = await signIn(await fx.studentAccount(student.id));
    expect(await isRollCallTaker(plain, "student")).toBe(false);
    expect(await isRollCallTaker(staff, "staff")).toBe(false);
  });
});
