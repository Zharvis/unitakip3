import { Suspense } from "react";
import type { Role } from "@/lib/access";
import { requireStaff } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as users from "@/lib/users";
import { Empty, PageHeader } from "@/components/ui";
import { UsersConsole, type AdminUser, type LinkableStudent } from "./users-console";
import { ListSkeleton } from "@/components/skeleton";

/** Users are listed by role, most access first, then by name. */
const ROLE_ORDER: Record<Role, number> = { admin: 0, staff: 1, student: 2, pending: 3 };

export const generateMetadata = pageTitle("administration.title");

export default async function AdminPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("admin.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={6} />}>
        <AdminConsole />
      </Suspense>
    </>
  );
}

async function AdminConsole() {
  const [{ supabase, staff }, { t, f, locale }] = await Promise.all([requireStaff(), getI18n()]);
  if (staff.role !== "admin") return <Empty>{t("errors.adminOnly")}</Empty>;

  const { profiles, unlinkedStudents } = await users.listForAdmin(supabase);
  const unlinked: LinkableStudent[] = unlinkedStudents.map((s) => ({
    id: s.id,
    name: t("common.fullName", { first: s.firstName, last: s.lastName }),
  }));

  const rows: AdminUser[] = profiles.map((u) => ({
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
    signedUp: f.dateTime(u.createdAt),
  }));
  const byName = new Intl.Collator(locale);

  return (
    <UsersConsole
      pending={rows.filter((u) => u.role === "pending") /* oldest first, the order they arrived in */}
      users={rows.filter((u) => u.role !== "pending").sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || byName.compare(a.name, b.name))}
      selfId={staff.id}
      unlinked={unlinked}
    />
  );
}
