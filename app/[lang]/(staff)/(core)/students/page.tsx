import { Suspense } from "react";
import { ListPlus, Plus } from "lucide-react";
import { parseId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { groupFilter } from "@/lib/group-kind";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { rosterFlagFilter } from "@/lib/roster";
import { firstParam } from "@/lib/search-params";
import * as students from "@/lib/students";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { Card, Empty, PageHeader, input, label } from "@/components/ui";
import { studentBadges } from "@/modules/registry";
import { createStudent } from "./actions";
import { BulkAddStudents } from "./bulk-add";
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
    </>
  );
}

type List = ReturnType<typeof loadList>;

async function loadList(searchParams: Props["searchParams"]) {
  const [{ supabase, staff }, i18n, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const attention = rosterFlagFilter(sp.attention);
  const read = (groupId: number | null) =>
    students.list(supabase, {
      groupId,
      attention,
      name: (first, last) => i18n.t("common.fullName", { first, last }),
      compare: i18n.f.compare,
    });
  // The Groups and the list load together; an id that is no Group or Club (an old bookmark) lists
  // everyone, read again without it.
  const asked = parseId(firstParam(sp.group));
  const [groups, askedRoster] = await Promise.all([getGroups(supabase), read(asked)]);
  const groupId = groupFilter(sp.group, groups);
  const roster = groupId === asked ? askedRoster : await read(groupId);
  return { supabase, staff, i18n, groups, groupId, attention, roster };
}

/** For admins: New student and Add several (bulk add), each opening its dialog. */
async function NewStudentButtons({ list }: { list: List }) {
  const {
    staff,
    i18n: { t },
    roster,
  } = await list;
  if (staff.role !== "admin") return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DialogButton label={t("students.bulk.open")} icon={<ListPlus aria-hidden />} title={t("students.bulk.title")} variant="secondary">
        <BulkAddStudents existing={roster.existingNames} />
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

async function StudentList({ list }: { list: List }) {
  const { supabase, staff, i18n, groups, groupId, attention, roster } = await list;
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
            isAdmin={staff.role === "admin"}
            groups={groups}
            // A new filter starts a new selection.
            key={`${groupId ?? "all"}-${attention ?? "all"}`}
            groupId={groupId}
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
