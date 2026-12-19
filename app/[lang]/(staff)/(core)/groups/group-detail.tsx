import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import type { Metadata } from "next";
import { ArrowLeft, Plus, Trash2, UserPlus } from "lucide-react";
import { isFacilityAdminRole } from "@/lib/access";
import { requireStaff } from "@/lib/auth";
import { parsePublicId } from "@/lib/action";
import * as groups from "@/lib/groups";
import { groupSections } from "@/lib/group-sections";
import * as students from "@/lib/students";
import { getI18n } from "@/lib/i18n/server";
import { NameCard } from "@/components/name-card";
import { studentHref } from "@/lib/routes";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { EditableCard } from "@/components/editable-card";
import { ColorPicker } from "@/components/color-picker";
import { Badge, Card, Dot, Empty, backLink, label } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { DEFAULT_GROUP_COLOR } from "@/lib/color-swatches";
import { DetailSkeleton } from "@/components/skeleton";
import { addMember, deleteGroup, updateGroup } from "./actions";
import { RemoveMemberButton } from "./remove-member-button";
import { ToastHost } from "@/components/toast-host";
import { PanelSlot } from "@/components/panel-slot";
import { groupPanels } from "@/modules/registry";
import { KIND, type GroupKind } from "@/lib/group-kind";

type Props = {
  kind: GroupKind;
  params: Promise<{ id: string }>;
};

/** The Group or Club of the URL, read once per request for both the page and its title. */
const loadGroup = cache(async (kind: GroupKind, id: string) => {
  const publicId = parsePublicId(id);
  if (publicId === null) return null;
  const { supabase } = await requireStaff();
  return groups.detailByPublicId(supabase, kind, publicId);
});

/** generateMetadata of a Group's or Club's page: titled with its name, or the not-found page's. */
export function groupTitle(kind: GroupKind) {
  return async ({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> => {
    const [{ t }, group] = await Promise.all([getI18n(), params.then(({ id }) => loadGroup(kind, id))]);
    return { title: group ? group.name : t("errors.page.notFoundTitle") };
  };
}

/**
 * The detail page of a Group (`/groups/[id]`) or a Club (`/clubs/[id]`): its members and details,
 * which are the Core's, and each Module's Group panel (ADR 0011), read through the registry.
 */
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
  const { id: param } = await params;
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t, f } = i18n;
  const isAdmin = isFacilityAdminRole(staff.role);

  const group = await loadGroup(kind, param);
  if (!group) notFound();
  const id = group.id;

  const [activeStudents, allGroups] = await Promise.all([
    students.active(supabase, { groupId: null }),
    kind === "club" ? groups.getGroups(supabase) : Promise.resolve([]),
  ]);

  const members = group.members.map((m) => ({
    id: m.id,
    publicId: m.publicId,
    name: t("common.fullName", { first: m.firstName, last: m.lastName }),
    groupId: kind === "club" ? m.groupId : null,
  }));
  const realGroups = allGroups.filter((g) => g.kind === "group");
  const memberSections = groupSections(members, realGroups, f.compare);
  const headed = kind === "club" && memberSections.some((s) => s.group !== null);
  const memberIds = new Set(members.map((m) => m.id));
  const nonMembers = activeStudents.filter((s) => !memberIds.has(s.id));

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
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Holds the toast after removing a member, whose card is gone by then. */}
        <ToastHost>
          <Card
            title={<>{t("groups.members")} <Badge>{f.number(members.length)}</Badge></>}
            actions={
              nonMembers.length > 0 && (
                <DialogButton label={t("groups.addMember")} icon={<UserPlus aria-hidden />} title={t("groups.addMember")} variant="secondary">
                  <DialogForm action={addMember} submit={<><Plus aria-hidden />{t("common.add")}</>}>
                    <input type="hidden" name="group_id" value={id} />
                    <Field>
                      <FieldLabel>{t("common.student")}</FieldLabel>
                      <Select name="student_id" required placeholder={t("common.pickStudent")}>
                        <SelectTrigger data-autofocus />
                        <SelectContent>
                          {nonMembers.map((s) => (
                            <SelectItem key={s.id} value={String(s.id)}>
                              {t("common.fullName", { first: s.firstName, last: s.lastName })}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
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
                              href={studentHref(m.publicId)}
                              tags={
                                <span className="relative z-10 ms-auto -me-1.5">
                                  <RemoveMemberButton groupId={id} groupName={group.name} studentId={m.id} name={m.name} className="!py-0.5" />
                                </span>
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
        </ToastHost>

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
            <Field>
              <FieldLabel>{t("common.name")}</FieldLabel>
              <Input name="name" required defaultValue={group.name} />
            </Field>
            {/* Not a <label>: a press inside the picker's popup would go to the label's control, its trigger. */}
            <div className={label}>
              <span>{t("common.colour")}</span>
              <ColorPicker defaultValue={group.color ?? DEFAULT_GROUP_COLOR} />
            </div>
            <Field>
              <FieldLabel>{t("common.description")}</FieldLabel>
              <Input name="description" defaultValue={group.description ?? ""} />
            </Field>
          </EditableCard>
        )}
      </div>

      {groupPanels.map(({ module, Panel }) => (
        <PanelSlot
          key={module.id}
          loading={t("common.loading")}
          failed={t("roster.panelFailed", { module: t(module.name) })}
        >
          <Panel supabase={supabase} i18n={i18n} viewer={staff} group={{ id, publicId: group.publicId, kind }} />
        </PanelSlot>
      ))}
    </div>
  );
}
