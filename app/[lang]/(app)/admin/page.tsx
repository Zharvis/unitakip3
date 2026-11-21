import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { Empty, PageHeader } from "@/components/ui";
import { UsersConsole, type AdminUser, type LinkableStudent } from "./users-console";
import { ListSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("admin.title");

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
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  if (staff.role !== "admin") return <Empty>{t("errors.adminOnly")}</Empty>;

  const [settings, { data: profiles }, { data: students }] = await Promise.all([
    getSettings(supabase),
    supabase.from("profiles").select("id, full_name, email, role, student_id, created_at").order("created_at").then(check),
    supabase.from("students").select("id, first_name, last_name, is_active").order("last_name").order("first_name").then(check),
  ]);

  const studentById = new Map(students.map((s) => [s.id, s]));
  const linked = new Set(profiles.map((u) => u.student_id).filter((id) => id !== null));
  // A Student account can be linked to an active Student nobody else is linked to.
  const unlinked: LinkableStudent[] = students
    .filter((s) => s.is_active && !linked.has(s.id))
    .map((s) => ({ id: s.id, name: t("common.sortName", { first: s.first_name, last: s.last_name }) }));

  const rows: AdminUser[] = profiles.map((u) => {
    const s = u.student_id !== null ? studentById.get(u.student_id) : undefined;
    return {
      id: u.id,
      name: u.full_name || u.email,
      email: u.full_name ? u.email : null,
      role: u.role,
      studentId: u.student_id,
      student: s ? { name: t("common.fullName", { first: s.first_name, last: s.last_name }), active: s.is_active } : null,
      signedUp: f.dateTime(u.created_at, settings.timezone),
    };
  });

  return (
    <UsersConsole
      pending={rows.filter((u) => u.role === "pending").reverse() /* newest first */}
      users={rows.filter((u) => u.role !== "pending")}
      selfId={staff.id}
      unlinked={unlinked}
    />
  );
}
