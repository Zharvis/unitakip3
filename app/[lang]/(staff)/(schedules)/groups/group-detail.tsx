import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, History, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getGroups, groupOf } from "@/lib/groups";
import { groupSections } from "@/lib/group-sections";
import * as groupPlan from "@/modules/schedules/group-plan";
import { getI18n } from "@/lib/i18n/server";
import { NameCard } from "@/components/name-card";
import { studentHref } from "@/lib/routes";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { EditableCard } from "@/components/editable-card";
import { ColorPicker } from "@/components/color-picker";
import { Badge, Card, Dot, Empty, backLink, btn, input, label } from "@/components/ui";
import { DEFAULT_GROUP_COLOR } from "@/lib/color-swatches";
import { WeekView } from "@/modules/schedules/components/weekly-plan";
import { DetailSkeleton } from "@/components/skeleton";
import { addMember, deleteGroup, removeMember, updateGroup } from "./actions";
import { ArchivedPlansCard } from "./archived-plans";
import { KIND, type GroupKind } from "@/lib/group-kind";

type Props = {
  kind: GroupKind;
  params: Promise<{ id: string }>;
};

/** The detail page of a Group (`/groups/[id]`) or a Club (`/clubs/[id]`): members and its active weekly plan, read-only. */
export async function GroupDetailPage(props: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <Group {...props} />
    </Suspense>
  );
}

async function Group({ kind, params }: Props) {
  const { path, ns, nav } = KIND[kind];
  const id = parseId((await params).id);
  if (id === null) notFound();
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const isAdmin = staff.role === "admin";

  const { data: group } = check(
    await supabase
      .from("groups")
      .select("*, group_members(student:students(id, first_name, last_name, group_members(group_id, group_kind)))")
      .eq("id", id)
      .eq("kind", kind)
      .maybeSingle(),
  );
  if (!group) notFound();

  const [entries, archives, students, allGroups] = await Promise.all([
    groupPlan.of(supabase, id),
    groupPlan.archives(supabase, id),
    supabase.from("students").select("id, first_name, last_name").eq("is_active", true).order("first_name").order("last_name").then(check),
    kind === "club" ? getGroups(supabase) : Promise.resolve([]),
  ]);

  const members = group.group_members.flatMap((m) =>
    m.student
      ? [
          {
            id: m.student.id,
            name: t("common.fullName", { first: m.student.first_name, last: m.student.last_name }),
            groupId: kind === "club" ? groupOf(m.student.group_members) : null,
          },
        ]
      : [],
  );
  const realGroups = allGroups.filter((g) => g.kind === "group");
  const memberSections = groupSections(members, realGroups, f.compare);
  const headed = kind === "club" && memberSections.some((s) => s.group !== null);
  const memberIds = new Set(members.map((m) => m.id));
  const nonMembers = students.data.filter((s) => !memberIds.has(s.id));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={path} className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t(nav)}
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-[-0.01em]">
          <Dot color={group.color} />
          {group.name}
        </h1>
        <Link href={`/history?group=${group.id}`} className={`${btn.secondary} ms-auto`}>
          <History aria-hidden />
          {t("nav.history")}
        </Link>
      </div>

      <Card
        title={t("groups.weeklyPlan")}
        actions={
          <Link href={`${path}/${id}/plan`} className={btn.secondary}>
            <Pencil aria-hidden />
            {t("common.edit")}
          </Link>
        }
      >
        {entries.length === 0 ? <Empty>{t("groups.noEntries")}</Empty> : <WeekView entries={entries} />}
      </Card>

      {archives.length > 0 && <ArchivedPlansCard archives={archives} />}

      <div className="grid gap-6 md:grid-cols-2">
        <Card
          title={<>{t("groups.members")} <Badge>{f.number(members.length)}</Badge></>}
          actions={
            nonMembers.length > 0 && (
              <DialogButton label={t("groups.addMember")} icon={<UserPlus aria-hidden />} title={t("groups.addMember")} variant="secondary">
                <DialogForm action={addMember} submit={<><Plus aria-hidden />{t("common.add")}</>}>
                  <input type="hidden" name="group_id" value={id} />
                  <label className={label}>
                    {t("common.student")}
                    <select name="student_id" required defaultValue="" data-autofocus className={input}>
                      <option value="" disabled>
                        {t("common.pickStudent")}
                      </option>
                      {nonMembers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {t("common.fullName", { first: s.first_name, last: s.last_name })}
                        </option>
                      ))}
                    </select>
                  </label>
                </DialogForm>
              </DialogButton>
            )
          }
        >
          {members.length === 0 ? (
            <Empty>{t("groups.noMembers")}</Empty>
          ) : (
            <div
              className="room flex flex-col gap-3 p-2"
              style={{ "--c": group.color ?? undefined } as React.CSSProperties}
            >
              {memberSections.map(({ group: sectionGroup, students: sectionMembers }) => {
                const heading = sectionGroup?.name ?? t("students.groups.noGroup");
                return (
                  <section key={sectionGroup?.id ?? "none"} aria-label={headed ? heading : undefined}>
                    {headed && (
                      <h3 className="flex items-center gap-1.5 px-1 pb-1.5 text-xs font-bold text-mute">
                        {sectionGroup && <Dot color={sectionGroup.color} />}
                        <span className="truncate">{heading}</span>
                        <span className="text-faint">{f.number(sectionMembers.length)}</span>
                      </h3>
                    )}
                    <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-1.5">
                      {sectionMembers.map((m) => (
                        <li key={m.id} className="grid">
                          <NameCard
                            name={m.name}
                            href={studentHref(m.id)}
                            tags={
                              <ActionForm action={removeMember} className="relative z-10 ms-auto -me-1.5">
                                <input type="hidden" name="group_id" value={id} />
                                <input type="hidden" name="student_id" value={m.id} />
                                <SubmitButton variant="dangerIcon" className="!py-0.5" title={t("groups.removeMember")}>
                                  <Trash2 aria-hidden />
                                </SubmitButton>
                              </ActionForm>
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </Card>

        {isAdmin && (
          <EditableCard
            title={t("groups.details")}
            action={updateGroup.bind(null, kind)}
            view={
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-mute">{t("common.name")}</dt>
                <dd>{group.name}</dd>
                <dt className="text-mute">{t("common.colour")}</dt>
                <dd>
                  <Dot color={group.color} />
                </dd>
                <dt className="text-mute">{t("common.description")}</dt>
                <dd>{group.description || "—"}</dd>
              </dl>
            }
            extra={
              <ActionForm
                action={deleteGroup.bind(null, kind)}
                confirm={t(`${ns}.deleteConfirm`)}
                className="mt-4 border-t border-line pt-4"
              >
                <input type="hidden" name="id" value={id} />
                <SubmitButton variant="danger">
                  <Trash2 aria-hidden />
                  {t(`${ns}.delete`)}
                </SubmitButton>
              </ActionForm>
            }
          >
            <input type="hidden" name="id" value={id} />
            <label className={label}>
              {t("common.name")}
              <input name="name" required defaultValue={group.name} className={input} />
            </label>
            <label className={label}>
              {t("common.colour")}
              <ColorPicker defaultValue={group.color ?? DEFAULT_GROUP_COLOR} />
            </label>
            <label className={label}>
              {t("common.description")}
              <input name="description" defaultValue={group.description ?? ""} className={input} />
            </label>
          </EditableCard>
        )}
      </div>
    </div>
  );
}
