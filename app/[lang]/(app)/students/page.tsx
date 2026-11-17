import Link from "next/link";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, PageHeader, input, label } from "@/components/ui";
import { nameKey } from "@/lib/student-list";
import { createStudent } from "./actions";
import { BulkAddStudents } from "./bulk-add";

export const generateMetadata = pageTitle("students.title");

export default async function StudentsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("students.title")} />
      <Suspense fallback={<Empty>{t("common.loading")}</Empty>}>
        <StudentList />
      </Suspense>
    </>
  );
}

async function StudentList() {
  const [{ supabase, staff }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const { data: students } = check(
    await supabase
      .from("students")
      .select("id, first_name, last_name, is_active, outside_paused, group_members(groups(id, name, color)), student_schedule_entries(count)")
      .order("is_active", { ascending: false })
      .order("last_name")
      .order("first_name"),
  );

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
          <details className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
            <summary className="cursor-pointer text-sm font-medium text-slate-600 dark:text-slate-400">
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
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="pb-2 font-medium">{t("students.columns.name")}</th>
                <th className="pb-2 font-medium">{t("students.columns.groups")}</th>
                <th className="pb-2 font-medium">{t("students.columns.uniEntries")}</th>
                <th className="pb-2 font-medium">{t("students.columns.status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {students.map((s) => (
                <tr key={s.id} className={s.is_active ? "" : "opacity-50"}>
                  <td className="py-2">
                    <Link href={`/students/${s.id}`} className="font-medium hover:underline">
                      {t("common.sortName", { first: s.first_name, last: s.last_name })}
                    </Link>
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-2">
                      {s.group_members.map(
                        (m) =>
                          m.groups && (
                            <span key={m.groups.id} className="inline-flex items-center gap-1">
                              <Dot color={m.groups.color} />
                              {m.groups.name}
                            </span>
                          ),
                      )}
                    </div>
                  </td>
                  <td className="py-2">{s.student_schedule_entries[0]?.count ?? 0}</td>
                  <td className="py-2">
                    <div className="flex gap-1">
                      {!s.is_active && <Badge>{t("common.inactive")}</Badge>}
                      {s.outside_paused && <Badge tone="amber">{t("students.planPaused")}</Badge>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
