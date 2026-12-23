import { isFacilityAdminRole, type Role } from "@/lib/access";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import type { ModuleManifest } from "@/lib/module-manifest";
import * as users from "@/lib/users";
import { UsersConsole, type AdminUser, type LinkableStudent } from "./users-console";

/** Users are listed by role, most access first, then by name. */
const ROLE_ORDER: Record<Role, number> = { facility_admin: 0, staff: 1, student: 2, guest: 3, pending: 4, system_admin: 5 };

/**
 * The Users category's body. Only admins have the category (the navigation hides it from everyone
 * else), so for anyone else the page does not exist: a 404, not an empty state. The page passes the
 * Modules that support Guests, from the registry.
 */
export async function AdminConsole({ guestModules }: { guestModules: readonly Pick<ModuleManifest, "id" | "name">[] }) {
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  if (!isFacilityAdminRole(staff.role)) notFound();

  const { profiles, unlinkedStudents } = await users.listForAdmin(supabase);
  const unlinked: LinkableStudent[] = unlinkedStudents.map((s) => ({
    id: s.id,
    name: t("common.fullName", { first: s.firstName, last: s.lastName }),
  }));

  const rows: AdminUser[] = profiles
    .filter((u) => u.role !== "system_admin")
    .map((u) => ({
    id: u.id,
    name: u.fullName || u.email,
    email: u.fullName ? u.email : null,
    role: u.role,
    studentId: u.studentId,
    student: u.student
      ? { name: t("common.fullName", { first: u.student.firstName, last: u.student.lastName }), active: u.student.isActive }
      : null,
    match: u.suggestedStudent
      ? { id: u.suggestedStudent.id, name: t("common.fullName", { first: u.suggestedStudent.firstName, last: u.suggestedStudent.lastName }) }
      : null,
    rollCallTaker: u.rollCallTaker,
    moduleAccess: u.moduleAccess,
    signedUp: f.dateTime(u.createdAt),
  }));

  return (
    <UsersConsole
      pending={rows.filter((u) => u.role === "pending") /* oldest first, the order they arrived in */}
      users={rows.filter((u) => u.role !== "pending").sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || f.compare(a.name, b.name))}
      selfId={staff.id}
      unlinked={unlinked}
      guestModules={guestModules.map((m) => ({ id: m.id, name: t(m.name) }))}
    />
  );
}
