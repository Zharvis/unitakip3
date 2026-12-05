import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, History, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { kindSections } from "@/lib/group-kind";
import { getGroups, groupOf } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { EditableCard } from "@/components/editable-card";
import { PanelSlot } from "@/components/panel-slot";
import { DetailSkeleton } from "@/components/skeleton";
import { Badge, Card, Dot, Empty, backLink, btn, input, label } from "@/components/ui";
import { studentPanels } from "@/modules/registry";
import {
  deleteStudent,
  setStudentClubs,
  setStudentGroup,
  updateStudent,
} from "../actions";

export const generateMetadata = pageTitle("students.pageTitle");

/**
 * The Student page: the Student's details, Student account and Group and Club memberships, which
 * are the Core's, and each Module's Student panel (ADR 0011), read through the registry.
 */
export default async function StudentPage({ params }: PageProps<"/[lang]/students/[id]">) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <Student params={params} />
    </Suspense>
  );
}

async function Student({ params }: { params: PageProps<"/[lang]/students/[id]">["params"] }) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t } = i18n;
  const isAdmin = staff.role === "admin";

  const [{ data: student }, groups, { data: notes }, { data: account }] = await Promise.all([
    supabase
      .from("students")
      .select("id, first_name, last_name, is_active, group_members(group_id, group_kind)")
      .eq("id", id)
      .maybeSingle()
      .then(check),
    getGroups(supabase),
    // Staff notes aren't readable from the table (students must not see them).
    supabase.rpc("student_notes", { p_student: id }).then(check),
    supabase.from("profiles").select("email").eq("student_id", id).maybeSingle().then(check),
  ]);
  if (!student) notFound();

  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const memberOf = new Set(student.group_members.map((m) => m.group_id));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/students" className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("nav.students")}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{name}</h1>
        {!student.is_active && <Badge>{t("common.inactive")}</Badge>}
        <Link href={`/history?student=${student.id}`} className={`${btn.secondary} ms-auto`}>
          <History aria-hidden />
          {t("nav.history")}
        </Link>
      </div>

      {studentPanels.map(({ module, Panel }) => (
        <PanelSlot
          key={module.id}
          loading={t("common.loading")}
          failed={t("roster.panelFailed", { module: t(module.name) })}
        >
          <Panel
            supabase={supabase}
            i18n={i18n}
            viewer={staff}
            student={{
              id: student.id,
              firstName: student.first_name,
              lastName: student.last_name,
              isActive: student.is_active,
            }}
          />
        </PanelSlot>
      ))}

      <div className="grid gap-6 md:grid-cols-2">
        <Card title={t("roster.studentAccount")}>
          <p className="text-sm">
            {account ? (
              <>
                <span className="font-semibold">{t("students.account.linked")}</span>{" "}
                <span className="text-mute">{account.email}</span>
              </>
            ) : (
              <span className="text-mute">{t("students.account.none")}</span>
            )}
          </p>
        </Card>

        {kindSections(groups).map(({ kind, items }) =>
          kind === "group" ? (
            <GroupCard key={kind} studentId={student.id} options={items} groupId={groupOf(student.group_members)} />
          ) : (
            <ClubsCard key={kind} studentId={student.id} options={items} memberOf={memberOf} />
          ),
        )}

        <EditableCard
          title={t("students.details.title")}
          canEdit={isAdmin}
          action={updateStudent}
          view={
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-mute">{t("common.name")}</dt>
              <dd>{name}</dd>
              <dt className="text-mute">{t("students.details.notes")}</dt>
              <dd className="whitespace-pre-line">{notes || "—"}</dd>
              <dt className="text-mute">{t("students.details.status")}</dt>
              <dd>{t(student.is_active ? "students.details.isActive" : "students.details.isInactive")}</dd>
            </dl>
          }
          extra={
            <ActionForm
              action={deleteStudent}
              confirm={t("students.details.deleteConfirm")}
              className="mt-4 border-t border-line pt-4"
            >
              <input type="hidden" name="id" value={student.id} />
              <SubmitButton variant="danger">
                <Trash2 aria-hidden />
                {t("students.details.delete")}
              </SubmitButton>
            </ActionForm>
          }
        >
          <input type="hidden" name="id" value={student.id} />
          <div className="flex flex-wrap gap-3">
            <label className={label}>
              {t("students.firstName")}
              <input name="first_name" required defaultValue={student.first_name} className={input} />
            </label>
            <label className={label}>
              {t("students.lastName")}
              <input name="last_name" required defaultValue={student.last_name} className={input} />
            </label>
          </div>
          <label className={label}>
            {t("students.details.notes")}
            <textarea name="notes" rows={2} defaultValue={notes ?? ""} className={input} />
          </label>
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" name="is_active" defaultChecked={student.is_active} />
            {t("students.details.active")}
          </label>
        </EditableCard>
      </div>
    </div>
  );
}

type MembershipOption = { id: number; name: string; color: string | null };

/** The student's one Group, behind Edit: picking another Group moves them, "No group" clears it. */
async function GroupCard({
  studentId,
  options,
  groupId,
}: {
  studentId: number;
  options: MembershipOption[];
  groupId: number | null;
}) {
  const { t } = await getI18n();
  const current = options.find((g) => g.id === groupId);
  if (options.length === 0) {
    return (
      <Card title={t("students.groups.title")}>
        <Empty>{t("students.groups.none")}</Empty>
      </Card>
    );
  }
  return (
    <EditableCard
      title={t("students.groups.title")}
      action={setStudentGroup}
      view={
        <p className="inline-flex items-center gap-2 text-sm">
          {current ? (
            <>
              <Dot color={current.color} />
              {current.name}
            </>
          ) : (
            <span className="text-mute">{t("students.groups.noGroup")}</span>
          )}
        </p>
      }
    >
      <input type="hidden" name="student_id" value={studentId} />
      <p className="text-sm text-mute">{t("students.groups.hint")}</p>
      <label className={label}>
        {t("students.groups.group")}
        <select name="group_id" defaultValue={current?.id ?? ""} className={input}>
          <option value="">{t("students.groups.noGroup")}</option>
          {options.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
    </EditableCard>
  );
}

/** The student's Clubs, behind Edit: any number of them, saved together. Their Group is left alone. */
async function ClubsCard({
  studentId,
  options,
  memberOf,
}: {
  studentId: number;
  options: MembershipOption[];
  memberOf: Set<number>;
}) {
  const { t } = await getI18n();
  if (options.length === 0) {
    return (
      <Card title={t("students.clubs.title")}>
        <Empty>{t("students.clubs.none")}</Empty>
      </Card>
    );
  }
  const clubs = options.filter((g) => memberOf.has(g.id));
  return (
    <EditableCard
      title={t("students.clubs.title")}
      action={setStudentClubs}
      view={
        clubs.length === 0 ? (
          <p className="text-sm text-mute">{t("students.clubs.noClubs")}</p>
        ) : (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {clubs.map((g) => (
              <li key={g.id} className="inline-flex items-center gap-1.5">
                <Dot color={g.color} />
                {g.name}
              </li>
            ))}
          </ul>
        )
      }
    >
      <input type="hidden" name="student_id" value={studentId} />
      <div className="flex flex-wrap gap-3 text-sm">
        {options.map((g) => (
          <label key={g.id} className="inline-flex items-center gap-1.5">
            <input type="checkbox" name="group_id" value={g.id} defaultChecked={memberOf.has(g.id)} />
            <Dot color={g.color} />
            {g.name}
          </label>
        ))}
      </div>
    </EditableCard>
  );
}
