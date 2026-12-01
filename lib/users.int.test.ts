// Admin User and role management through lib/users.ts against the local Supabase stack:
// listForAdmin, countPending, setRoles (partial-batch progress, SQLSTATEs, RLS), and deletePending.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupFixtures, signIn, type TestUser, type UserClient } from "@/integration/fixtures";
import { UserError } from "@/lib/action";
import * as users from "@/lib/users";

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
