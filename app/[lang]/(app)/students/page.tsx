import { Suspense } from "react";
import { Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getGroups, getLocations } from "@/lib/data";
import { dateToLocal } from "@/lib/time";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Empty, PageHeader, input, label } from "@/components/ui";
import { nameKey } from "@/lib/student-list";
import { createStudent } from "./actions";
import { BulkAddStudents } from "./bulk-add";
import { StudentTable } from "./student-table";
import { ListSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("students.title");

export default async function StudentsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("students.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
        <StudentList />
      </Suspense>
    </>
  );
}

async function StudentList() {
  const [{ supabase, staff }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const [{ data: students }, groups, locations] = await Promise.all([
    supabase
      .from("students")
      .select(
        "id, first_name, last_name, is_active, outside_paused, group_members(groups(id, name, color, kind)), student_schedule_entries(count), uni_plan_submissions(id, status)",
      )
      .eq("uni_plan_submissions.status", "pending")
      .order("is_active", { ascending: false })
      .order("last_name")
      .order("first_name")
      .then(check),
    getGroups(supabase),
    getLocations(supabase),
  ]);
  // The exception form starts today 09:00 to 10:00, as on the student page.
  const today = dateToLocal(new Date()).slice(0, 11);

  return (
    <div className="flex flex-col gap-6">
      {staff.role === "admin" && (
        <Card title={t("students.addTitle")}>
          <ActionForm action={createStudent} className="flex flex-wrap items-end gap-3">
            <label className={label}>
              {t("students.firstName")}
              <input name="first_name" required className={input} />
            </label>
            <label className={label}>
              {t("students.lastName")}
              <input name="last_name" required className={input} />
            </label>
            <SubmitButton>
              <Plus aria-hidden />
              {t("common.add")}
            </SubmitButton>
          </ActionForm>
          <details className="mt-4 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm font-medium text-mute">
              {t("students.bulk.title")}
            </summary>
            <div className="mt-3">
              <BulkAddStudents existing={students.map((s) => nameKey(s.first_name, s.last_name))} />
            </div>
          </details>
        </Card>
      )}

      <Card>
        {students.length === 0 ? (
          <Empty>{t("students.empty")}</Empty>
        ) : (
          <StudentTable
            isAdmin={staff.role === "admin"}
            groups={groups}
            locations={locations}
            exceptionDefaults={{ startsAt: today + "09:00", endsAt: today + "10:00" }}
            students={students.map((s) => ({
              id: s.id,
              first_name: s.first_name,
              last_name: s.last_name,
              is_active: s.is_active,
              outside_paused: s.outside_paused,
              groups: s.group_members.flatMap((m) => (m.groups ? [m.groups] : [])),
              uniEntries: s.student_schedule_entries[0]?.count ?? 0,
              pendingSubmission: s.uni_plan_submissions.length > 0,
            }))}
          />
        )}
      </Card>
    </div>
  );
}
