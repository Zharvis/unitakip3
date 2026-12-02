// Admin User and role management through lib/users.ts against the local Supabase stack:
// listForAdmin, countPending, setRoles (partial-batch progress, SQLSTATEs, RLS), and deletePending.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import { homePath, isRollCallTaker, linkedStudentId } from "@/lib/access";
import { UserError } from "@/lib/action";
import { coreHistory, historyCatalog } from "@/lib/history";
import { readHistory } from "@/lib/history-server";
import { localeSettings } from "@/lib/i18n/config";
import { createI18n } from "@/lib/i18n/core";
import * as users from "@/lib/users";
import en from "@/locales/en/messages.json";

// The Core's own History (a Core test can't load the Module registry, ADR 0004).
const history = historyCatalog({ id: "core", label: "history.modules.core", describer: coreHistory }, []);

const fx = setupFixtures();

let adminUser: TestUser;
let admin: UserClient;
let staff: UserClient;

const extraUsers = new Set<string>();

const failsWith = (key: string) => expect.objectContaining({ constructor: UserError, key });

async function createDisposablePendingUser(): Promise<string> {
  const { data, error } = await fx.db.auth.admin.createUser({
    email: `int-del-${randomUUID()}@example.test`,
    password: randomUUID(),
    email_confirm: true,
    user_metadata: { full_name: "Disposable Pending" },
  });
  if (error || !data.user) throw new Error(`Disposable pending user failed: ${error?.message ?? "no user"}`);
  extraUsers.add(data.user.id);
  return data.user.id;
}

beforeAll(async () => {
  adminUser = await fx.admin();
  admin = await signIn(adminUser);
  staff = await signIn(await fx.staff());
});

afterAll(async () => {
  for (const id of extraUsers) {
    await fx.db.auth.admin.deleteUser(id);
  }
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

describe("deletePending", () => {
  it("deletes a pending User for admins and maps already-deleted (P0002), non-pending (55000), and RLS (42501)", async () => {
    const doomedId = await createDisposablePendingUser();

    // Non-admin is refused (42501) and the pending User remains.
    await expect(users.deletePending(staff, doomedId)).rejects.toEqual(failsWith("errors.forbidden"));

    // Admin deletes the pending User.
    await users.deletePending(admin, doomedId);
    extraUsers.delete(doomedId);
    const { data: gone } = await fx.db.from("profiles").select("id").eq("id", doomedId).maybeSingle();
    expect(gone).toBeNull();

    // Deleting the same User again raises userAlreadyDeleted (P0002).
    await expect(users.deletePending(admin, doomedId)).rejects.toEqual(failsWith("errors.userAlreadyDeleted"));

    // Deleting a non-pending User raises userNotPending (55000).
    const activeStaff = await fx.staff();
    await expect(users.deletePending(admin, activeStaff.id)).rejects.toEqual(failsWith("errors.userNotPending"));

    // Malformed id fails validation before touching the database.
    await expect(users.deletePending(admin, "not-a-uuid")).rejects.toEqual(failsWith("errors.invalidSelection"));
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
    expect(homePath({ role: "student", studentId: await linkedStudentId(taker, "student") })).toBe("/waiting");

    await fx.db.from("students").update({ is_active: true }).eq("id", student.id);
    expect(await isRollCallTaker(taker, "student")).toBe(true);
  });

  it("records granting and withdrawing in History under the Student, attributed to the admin, with no Notification", async () => {
    const { student, account } = await grantedAccount("History");
    await users.setRollCallTaker(admin, account.id, false);

    const i18n = createI18n(localeSettings("en"), en);
    const page = await readHistory(staff, history, i18n, { studentId: student.id, kind: "rollCallTakers" });
    const entries = page.items.filter((item) => item.table === "roll_call_taker").reverse();
    expect(entries.map((e) => [e.actorId, e.summary, e.changes.map((c) => [c.label, c.before, c.after])])).toEqual([
      [adminUser.id, `Taker ${student.last_name} · roll call taker`, [["Roll call taker", "off", "on"]]],
      [adminUser.id, `Taker ${student.last_name}`, [["Roll call taker", "on", "off"]]],
    ]);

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
