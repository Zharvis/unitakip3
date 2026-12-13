import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, History, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parsePublicId } from "@/lib/action";
import { kindSections } from "@/lib/group-kind";
import { getGroups, groupOf } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { studentHref } from "@/lib/routes";
import type { Supabase } from "@/lib/supabase";
import { OVERVIEW_TAB, STUDENT_TAB_PARAM, studentTab } from "@/lib/roster";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { EditableCard } from "@/components/editable-card";
import { PanelSlot } from "@/components/panel-slot";
import { DetailSkeleton } from "@/components/skeleton";
import { Badge, Card, Dot, Empty, backLink, btn } from "@/components/ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { studentPanels } from "@/modules/registry";
import {
  deleteStudent,
  setStudentClubs,
  setStudentGroup,
  updateStudent,
} from "../actions";

export const generateMetadata = pageTitle("students.pageTitle");

type Props = PageProps<"/[lang]/students/[id]">;

/**
 * The Student page: a header shown on every tab, then tabs. Overview holds the Core's parts (the
 * Student's details, Student account and Group and Club memberships); each Module offering a
 * Student panel (ADR 0011) has a tab of its own, in Module order, read through the registry. The
 * open tab is the `tab` search param, and only its content is read and shown.
 */
export default async function StudentPage({ params, searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <Student params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Student({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const [{ supabase, staff }, i18n, query] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const { t } = i18n;

  const [{ data: student }, groups] = await Promise.all([
    supabase
      .from("students")
      .select("id, public_id, first_name, last_name, is_active, group_members(group_id, group_kind)")
      .eq("public_id", publicId)
      .maybeSingle()
      .then(check),
    getGroups(supabase),
  ]);
  if (!student) notFound();

  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const memberOf = new Set(student.group_members.map((m) => m.group_id));
  const memberships = groups.filter((g) => memberOf.has(g.id));
  const open = studentTab(
    query[STUDENT_TAB_PARAM],
    studentPanels.map((p) => p.module.id),
  );
  const tabs = [
    { id: OVERVIEW_TAB, label: t("roster.tabs.overview") },
    ...studentPanels.map(({ module }) => ({ id: module.id, label: t(module.name) })),
  ];
  const panel = studentPanels.find((p) => p.module.id === open);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/students" className={backLink}>
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
            {t("nav.students")}
          </Link>
          <h1 className="text-2xl font-bold tracking-[-0.01em]">{name}</h1>
          {!student.is_active && <Badge>{t("common.inactive")}</Badge>}
          <Link href={`/administration/history?student=${student.public_id}`} className={`${btn.secondary} ms-auto`}>
            <History aria-hidden />
            {t("nav.history")}
          </Link>
        </div>
        {memberships.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={t("roster.memberships")}>
            {/* The Group first, then the Clubs. */}
            {kindSections(memberships).flatMap(({ items }) =>
              items.map((g) => (
                <li key={g.id} className="inline-flex items-center gap-1.5">
                  <Dot color={g.color} />
                  {g.name}
                </li>
              )),
            )}
          </ul>
        )}
        <nav className="flex flex-wrap gap-1 text-sm" aria-label={t("roster.tabs.label")}>
          {tabs.map((tab) => (
            <Link
              key={tab.id}
              href={studentHref(student.public_id, { tab: tab.id })}
              aria-current={tab.id === open ? "page" : undefined}
              className={tab.id === open ? btn.primary : btn.ghost}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </header>

      {panel ? (
        <PanelSlot
          key={panel.module.id}
          loading={t("common.loading")}
          failed={t("roster.panelFailed", { module: t(panel.module.name) })}
        >
          <panel.Panel
            supabase={supabase}
            i18n={i18n}
            viewer={staff}
            student={{
              id: student.id,
              publicId: student.public_id,
              firstName: student.first_name,
              lastName: student.last_name,
              isActive: student.is_active,
            }}
          />
        </PanelSlot>
      ) : (
        <Overview supabase={supabase} isAdmin={staff.role === "admin"} student={student} name={name} groups={groups} memberOf={memberOf} />
      )}
    </div>
  );
}

/** The Overview tab: the Core's parts of the Student page. */
async function Overview({
  supabase,
  isAdmin,
  student,
  name,
  groups,
  memberOf,
}: {
  supabase: Supabase;
  isAdmin: boolean;
  student: {
    id: number;
    first_name: string;
    last_name: string;
    is_active: boolean;
    group_members: Parameters<typeof groupOf>[0];
  };
  name: string;
  groups: Awaited<ReturnType<typeof getGroups>>;
  memberOf: Set<number>;
}) {
  const { t } = await getI18n();
  const [{ data: notes }, { data: account }] = await Promise.all([
    // Staff notes aren't readable from the table (students must not see them).
    supabase.rpc("student_notes", { p_student: student.id }).then(check),
    supabase.from("profiles").select("email").eq("student_id", student.id).maybeSingle().then(check),
  ]);

  return (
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
          <Field>
            <FieldLabel>{t("students.firstName")}</FieldLabel>
            <Input name="first_name" required defaultValue={student.first_name} />
          </Field>
          <Field>
            <FieldLabel>{t("students.lastName")}</FieldLabel>
            <Input name="last_name" required defaultValue={student.last_name} />
          </Field>
        </div>
        <Field>
          <FieldLabel>{t("students.details.notes")}</FieldLabel>
          <Textarea name="notes" rows={2} defaultValue={notes ?? ""} />
        </Field>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox name="is_active" defaultChecked={student.is_active} />
          {t("students.details.active")}
        </label>
      </EditableCard>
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
      <Field>
        <FieldLabel>{t("students.groups.group")}</FieldLabel>
        <Select
          name="group_id"
          items={[
            { value: "", label: t("students.groups.noGroup") },
            ...options.map((g) => ({ value: String(g.id), label: g.name })),
          ]}
          defaultValue={current ? String(current.id) : ""}
        >
          <SelectTrigger />
          <SelectContent>
            <SelectItem value="">{t("students.groups.noGroup")}</SelectItem>
            {options.map((g) => (
              <SelectItem key={g.id} value={String(g.id)}>
                {g.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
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
          <label key={g.id} className="inline-flex cursor-pointer items-center gap-1.5">
            <Checkbox name="group_id" value={String(g.id)} defaultChecked={memberOf.has(g.id)} />
            <Dot color={g.color} />
            {g.name}
          </label>
        ))}
      </div>
    </EditableCard>
  );
}
