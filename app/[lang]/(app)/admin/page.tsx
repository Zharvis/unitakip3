import { Suspense } from "react";
import { Check } from "lucide-react";
import { ROLES, requireStaff, type Role } from "@/lib/auth";
import { check } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { setRole } from "./actions";
import { RoleForm, type LinkableStudent } from "./role-form";

export const generateMetadata = pageTitle("admin.title");

const ROLE_TONE: Record<Role, "slate" | "amber" | "blue" | "red"> = {
  pending: "amber",
  student: "slate",
  staff: "slate",
  admin: "blue",
};

export default async function AdminPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("admin.title")} />
      <Suspense fallback={<Empty>{t("common.loading")}</Empty>}>
        <AdminConsole />
      </Suspense>
    </>
  );
}

async function AdminConsole() {
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  if (staff.role !== "admin") return <Empty>{t("errors.adminOnly")}</Empty>;

  const [settings, { data: users }, { data: students }] = await Promise.all([
    getSettings(supabase),
    supabase.from("profiles").select("id, full_name, email, role, student_id, created_at").order("created_at").then(check),
    supabase.from("students").select("id, first_name, last_name, is_active").order("last_name").order("first_name").then(check),
  ]);
  const pending = users.filter((u) => u.role === "pending").reverse(); // newest first

  // A Student account can be linked to an active Student nobody else is linked to.
  const studentName = (s: (typeof students)[number]) => t("common.sortName", { first: s.first_name, last: s.last_name });
  const studentById = new Map(students.map((s) => [s.id, s]));
  const linked = new Set(users.map((u) => u.student_id).filter((id) => id !== null));
  const unlinked: LinkableStudent[] = students
    .filter((s) => s.is_active && !linked.has(s.id))
    .map((s) => ({ id: s.id, name: studentName(s) }));
  const linkedStudent = (u: (typeof users)[number]) => (u.student_id !== null ? studentById.get(u.student_id) : undefined);
  const linkOptions = (u: (typeof users)[number]) => {
    const current = linkedStudent(u);
    return current ? [{ id: current.id, name: studentName(current) }, ...unlinked] : unlinked;
  };

  const who = (u: (typeof users)[number]) => (
    <span className="flex min-w-0 flex-col">
      <span className="flex items-center gap-2 font-medium">
        {u.full_name || u.email}
        {u.id === staff.id && <Badge>{t("admin.you")}</Badge>}
      </span>
      {u.full_name && <span className="truncate text-xs text-mute">{u.email}</span>}
    </span>
  );

  return (
    <div className="flex flex-col gap-6">
      <Card title={t("admin.pendingTitle", { count: pending.length })}>
        {pending.length === 0 ? (
          <Empty>{t("admin.noPending")}</Empty>
        ) : (
          <>
            <p className="mb-3 text-sm text-mute">{t("admin.pendingNote")}</p>
            <ul className="flex flex-col divide-y divide-line text-sm">
              {pending.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-3 py-2">
                  {who(u)}
                  <span className="text-xs text-mute">
                    {t("admin.signedUp", { date: f.dateTime(u.created_at, settings.timezone) })}
                  </span>
                  <ActionForm action={setRole} className="ms-auto">
                    <input type="hidden" name="id" value={u.id} />
                    <input type="hidden" name="role" value="staff" />
                    <SubmitButton>
                      <Check aria-hidden />
                      {t("admin.approve")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card title={t("admin.usersTitle")}>
        <p className="mb-3 text-sm text-mute">{t("admin.usersNote")}</p>
        <ul className="flex flex-col divide-y divide-line text-sm">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 py-2">
              {who(u)}
              <Badge tone={ROLE_TONE[u.role]}>{t(`roles.${u.role}`)}</Badge>
              {u.role === "student" && <StudentLink student={linkedStudent(u)} />}
              <RoleForm
                userId={u.id}
                role={u.role}
                studentId={u.student_id}
                roles={ROLES}
                students={linkOptions(u)}
                disabled={u.id === staff.id}
              />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** The Student a student-role User is linked to, or a warning that they're not linked. */
async function StudentLink({ student }: { student: { first_name: string; last_name: string; is_active: boolean } | undefined }) {
  const { t } = await getI18n();
  if (!student) return <Badge tone="amber">{t("admin.notLinked")}</Badge>;
  return (
    <span className="flex items-center gap-1.5 text-xs text-mute">
      {t("admin.linkedTo", { name: t("common.fullName", { first: student.first_name, last: student.last_name }) })}
      {!student.is_active && <Badge>{t("common.inactive")}</Badge>}
    </span>
  );
}
