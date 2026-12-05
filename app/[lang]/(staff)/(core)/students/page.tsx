import { Suspense } from "react";
import { ListPlus, Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getGroups } from "@/lib/groups";
import { groupFilter } from "@/lib/group-kind";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { Card, Empty, PageHeader, input, label } from "@/components/ui";
import { nameKey } from "@/lib/student-list";
import { countRosterFlags, rosterFlagFilter, rosterFlags } from "@/lib/roster-attention";
import { studentBadges } from "@/modules/registry";
import { createStudent } from "./actions";
import { BulkAddStudents } from "./bulk-add";
import { StudentTable } from "./student-table";
import { ListSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("students.title");

type Props = PageProps<"/[lang]/students">;

/**
 * The student list; `?group=` narrows it to one Group or Club, like the board's Group filter, and
 * `?attention=` to the active students with one Needs attention flag (`lib/roster-attention.ts`).
 */
export default async function StudentsPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("students.title")}>
        <Suspense fallback={null}>
          <NewStudentButtons />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
        <StudentList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** For admins: New student and Add several (bulk add), each opening its dialog. */
async function NewStudentButtons() {
  const [{ supabase, staff }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  if (staff.role !== "admin") return null;
  const { data: names } = check(await supabase.from("students").select("first_name, last_name"));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DialogButton label={t("students.bulk.open")} icon={<ListPlus aria-hidden />} title={t("students.bulk.title")} variant="secondary">
        <BulkAddStudents existing={names.map((s) => nameKey(s.first_name, s.last_name))} />
      </DialogButton>
      <DialogButton label={t("students.new")} icon={<Plus aria-hidden />} title={t("students.new")}>
        <DialogForm action={createStudent} submit={<><Plus aria-hidden />{t("common.add")}</>}>
          <label className={label}>
            {t("students.firstName")}
            <input name="first_name" required data-autofocus className={input} />
          </label>
          <label className={label}>
            {t("students.lastName")}
            <input name="last_name" required className={input} />
          </label>
        </DialogForm>
      </DialogButton>
    </div>
  );
}

async function StudentList({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase, staff }, i18n, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const { t } = i18n;
  const [{ data: students }, groups] = await Promise.all([
    supabase
      .from("students")
      .select("id, first_name, last_name, is_active, group_members(groups(id, name, color, kind)), account:profiles(id)")
      .order("is_active", { ascending: false })
      .order("first_name")
      .order("last_name")
      .then(check),
    getGroups(supabase),
  ]);
  const groupId = groupFilter(sp.group, groups);
  const attention = rosterFlagFilter(sp.attention);
  // Narrowed to the Group's or Club's current members, so the counts and select-all follow it.
  const inGroup = (
    groupId === null ? students : students.filter((s) => s.group_members.some((m) => m.groups?.id === groupId))
  ).map((s) => ({
    s,
    flags: rosterFlags({
      isActive: s.is_active,
      groupKinds: s.group_members.flatMap((m) => (m.groups ? [m.groups.kind] : [])),
      hasAccount: s.account !== null,
    }),
  }));
  const counts = countRosterFlags(inGroup.map((r) => r.flags));
  // Then to the students with the picked flag, so select-all picks exactly them.
  const listed = (attention === null ? inGroup : inGroup.filter((r) => r.flags.has(attention))).map((r) => r.s);
  // What the Modules say about the listed students, next to their names.
  const badges = await studentBadges(supabase, i18n, listed.map((s) => s.id));

  return (
    <div className="flex flex-col gap-6">
      <Card>
        {students.length === 0 ? (
          <Empty>{t("students.empty")}</Empty>
        ) : (
          <StudentTable
            isAdmin={staff.role === "admin"}
            groups={groups}
            // A new filter starts a new selection.
            key={`${groupId ?? "all"}-${attention ?? "all"}`}
            groupId={groupId}
            attention={attention}
            attentionCounts={counts}
            students={listed.map((s) => ({
              id: s.id,
              first_name: s.first_name,
              last_name: s.last_name,
              is_active: s.is_active,
              groups: s.group_members.flatMap((m) => (m.groups ? [m.groups] : [])),
              badges: badges.get(s.id) ?? [],
            }))}
          />
        )}
      </Card>
    </div>
  );
}
