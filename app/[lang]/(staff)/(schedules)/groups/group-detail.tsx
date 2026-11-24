import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, History, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getSeasons, getSettings } from "@/modules/schedules/data";
import { planEntryFromRow } from "@/modules/schedules/plan-entry";
import { getI18n } from "@/lib/i18n/server";
import { NameCard } from "@/components/name-card";
import { studentHref } from "@/lib/routes";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, backLink, btn, input, label } from "@/components/ui";
import { WeekView } from "@/modules/schedules/components/weekly-plan";
import { DetailSkeleton } from "@/components/skeleton";
import { SeasonTabs, resolveSeason } from "./season-tabs";
import { addMember, deleteGroup, removeMember, updateGroup } from "./actions";
import { KIND, type GroupKind } from "@/lib/group-kind";

type Props = {
  kind: GroupKind;
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The detail page of a Group (`/groups/[id]`) or a Club (`/clubs/[id]`): members and its plan per Season, read-only. */
export async function GroupDetailPage(props: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <Group {...props} />
    </Suspense>
  );
}

async function Group({ kind, params, searchParams }: Props) {
  const { path, ns, nav } = KIND[kind];
  const id = parseId((await params).id);
  if (id === null) notFound();
  const { season: seasonParam } = await searchParams;
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const isAdmin = staff.role === "admin";

  const { data: group } = check(
    await supabase
      .from("groups")
      .select("*, group_members(student:students(id, first_name, last_name))")
      .eq("id", id)
      .eq("kind", kind)
      .maybeSingle(),
  );
  if (!group) notFound();

  const [settings, seasons, students] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    supabase.from("students").select("id, first_name, last_name").eq("is_active", true).order("last_name").then(check),
  ]);

  const seasonId = resolveSeason(seasons, seasonParam, settings.active_season_id);

  const { data: entries } = seasonId
    ? check(
        await supabase
          .from("group_schedule_entries")
          .select("id, weekday, start_time, end_time, title, location:locations(name, color)")
          .eq("group_id", id)
          .eq("season_id", seasonId),
      )
    : { data: [] };

  const members = group.group_members
    .flatMap((m) => (m.student ? [m.student] : []))
    .sort((a, b) => f.compare(a.last_name, b.last_name) || f.compare(a.first_name, b.first_name));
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
          seasonId && (
            <Link href={`${path}/${id}/plan?season=${seasonId}`} className={btn.secondary}>
              <Pencil aria-hidden />
              {t("common.edit")}
            </Link>
          )
        }
      >
        {seasons.length === 0 ? (
          <Empty>
            {t.rich("groups.noSeasons", {
              link: (chunks) => (
                <Link href="/settings" className="underline">
                  {chunks}
                </Link>
              ),
            })}
          </Empty>
        ) : (
          <>
            <SeasonTabs seasons={seasons} current={seasonId} activeId={settings.active_season_id} basePath={`${path}/${id}`} />
            {seasonId !== settings.active_season_id && (
              <p className="mb-3 text-sm text-mute">{t("groups.inactiveSeason")}</p>
            )}
            {entries.length === 0 ? <Empty>{t("groups.noEntries")}</Empty> : <WeekView entries={entries.map((e) => planEntryFromRow(e))} />}
          </>
        )}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title={<>{t("groups.members")} <Badge>{f.number(members.length)}</Badge></>}>
          {members.length === 0 ? (
            <Empty>{t("groups.noMembers")}</Empty>
          ) : (
            <ul
              className="room mb-4 grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-1.5 p-2"
              style={{ "--c": group.color ?? undefined } as React.CSSProperties}
            >
              {members.map((m) => (
                <li key={m.id} className="grid">
                  <NameCard
                    name={t("common.sortName", { first: m.first_name, last: m.last_name })}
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
          )}
          {nonMembers.length > 0 && (
            <ActionForm action={addMember} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="group_id" value={id} />
              <select name="student_id" required className={`${input} flex-1`} defaultValue="">
                <option value="" disabled>
                  {t("groups.addStudent")}
                </option>
                {nonMembers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {t("common.sortName", { first: s.first_name, last: s.last_name })}
                  </option>
                ))}
              </select>
              <SubmitButton variant="secondary">
                <Plus aria-hidden />
                {t("common.add")}
              </SubmitButton>
            </ActionForm>
          )}
        </Card>

        {isAdmin && (
          <Card title={t("groups.details")}>
            <ActionForm action={updateGroup.bind(null, kind)} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={id} />
              <label className={label}>
                {t("common.name")}
                <input name="name" required defaultValue={group.name} className={input} />
              </label>
              <label className={label}>
                {t("common.colour")}
                <input name="color" type="color" defaultValue={group.color ?? "#94a3a0"} className={`${input} h-9 w-14 p-1`} />
              </label>
              <label className={`${label} basis-full`}>
                {t("common.description")}
                <input name="description" defaultValue={group.description ?? ""} className={input} />
              </label>
              <SubmitButton variant="secondary">
                <Save aria-hidden />
                {t("common.save")}
              </SubmitButton>
            </ActionForm>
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
          </Card>
        )}
      </div>
    </div>
  );
}
