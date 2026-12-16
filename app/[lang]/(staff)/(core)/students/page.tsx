import { Suspense } from "react";
import { ListPlus, Plus, UserPlus } from "lucide-react";
import { isFacilityAdminRole } from "@/lib/access";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { groupFilter } from "@/lib/group-kind";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { rosterFlagFilter } from "@/lib/roster";
import * as students from "@/lib/students";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { Card, Empty, PageHeader } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { studentBadges } from "@/modules/registry";
import { createStudent } from "./actions";
import { BulkAddStudents } from "./bulk-add";
import { GroupCards } from "./group-cards";
import { StudentTable } from "./student-table";
import { ListSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("students.title");

type Props = PageProps<"/[lang]/students">;

/**
 * The student list; `?group=` narrows it to one Group or Club, like the board's Group filter, and
 * `?attention=` to the active students with one Needs attention flag (`students.list`).
 */
export default async function StudentsPage({ searchParams }: Props) {
  const { t } = await getI18n();
  // One read for the list and the admins' Bulk add, which checks names against it.
  const list = loadList(searchParams);
  return (
    <>
      <PageHeader title={t("students.title")}>
        <Suspense fallback={null}>
          <NewStudentButtons list={list} />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
        <StudentList list={list} />
      </Suspense>
      <Suspense fallback={null}>
        <GroupCards />
      </Suspense>
    </>
  );
}

type List = ReturnType<typeof loadList>;

async function loadList(searchParams: Props["searchParams"]) {
  const [{ supabase, staff }, i18n, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const attention = rosterFlagFilter(sp.attention);
  const groups = await getGroups(supabase);
  const selectedGroup = groupFilter(sp.group, groups);
  const groupId = selectedGroup?.id ?? null;
  const groupPublicId = selectedGroup?.publicId ?? null;
  const roster = await students.list(supabase, {
    groupId,
    attention,
    name: (first, last) => i18n.t("common.fullName", { first, last }),
    compare: i18n.f.compare,
  });
  return { supabase, staff, i18n, groups, groupPublicId, attention, roster };
}

/** For admins: New student and Add several (bulk add), each opening its dialog. */
async function NewStudentButtons({ list }: { list: List }) {
  const {
    staff,
    i18n: { t },
    roster,
  } = await list;
  if (!isFacilityAdminRole(staff.role)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DialogButton
        label={t("students.bulk.open")}
        icon={<ListPlus aria-hidden />}
        title={t("students.bulk.title")}
        variant="secondary"
        pageAction={{ key: "bulk", icon: <ListPlus />, order: 1 }}
      >
        <BulkAddStudents existing={roster.existingNames} />
      </DialogButton>
      <DialogButton
        label={t("students.new")}
        icon={<Plus aria-hidden />}
        title={t("students.new")}
        pageAction={{ key: "student", icon: <UserPlus />, order: 0 }}
      >
        <DialogForm action={createStudent} submit={<><Plus aria-hidden />{t("common.add")}</>}>
          <Field>
            <FieldLabel>{t("students.firstName")}</FieldLabel>
            <Input name="first_name" required data-autofocus />
          </Field>
          <Field>
            <FieldLabel>{t("students.lastName")}</FieldLabel>
            <Input name="last_name" required />
          </Field>
        </DialogForm>
      </DialogButton>
    </div>
  );
}

async function StudentList({ list }: { list: List }) {
  const { supabase, staff, i18n, groups, groupPublicId, attention, roster } = await list;
  // What the Modules say about the listed students, next to their names.
  const listed = roster.sections.flatMap((s) => s.students);
  const badges = await studentBadges(supabase, i18n, listed.map((s) => s.id));

  return (
    <div className="flex flex-col gap-6">
      <Card>
        {roster.total === 0 ? (
          <Empty>{i18n.t("students.empty")}</Empty>
        ) : (
          <StudentTable
            isAdmin={isFacilityAdminRole(staff.role)}
            groups={groups}
            // A new filter starts a new selection.
            key={`${groupPublicId ?? "all"}-${attention ?? "all"}`}
            groupPublicId={groupPublicId}
            attention={attention}
            attentionCounts={roster.counts}
            sections={roster.sections.map(({ group, students: rows }) => ({
              group,
              students: rows.map((s) => ({ ...s, badges: badges.get(s.id) ?? [] })),
            }))}
          />
        )}
      </Card>
    </div>
  );
}
