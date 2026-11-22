import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getLocations, getSeasons, getSettings } from "@/lib/data";
import { planEntryFromRow } from "@/lib/plan-entry";
import { getI18n } from "@/lib/i18n/server";
import { Card, Dot, Empty, backLink, btn } from "@/components/ui";
import { PlanEditor } from "@/components/plan-editor";
import { DetailSkeleton } from "@/components/skeleton";
import { addGroupEntries, deleteGroupEntry, updateGroupEntry } from "./actions";
import { SeasonTabs, resolveSeason } from "./season-tabs";
import { KIND, type GroupKind } from "@/lib/group-kind";

type Props = {
  kind: GroupKind;
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The plan editor of a Group (`/groups/[id]/plan`) or a Club (`/clubs/[id]/plan`). */
export async function GroupPlanPage(props: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <EditGroupPlan {...props} />
    </Suspense>
  );
}

async function EditGroupPlan({ kind, params, searchParams }: Props) {
  const { path, ns } = KIND[kind];
  const id = parseId((await params).id);
  if (id === null) notFound();
  const { season: seasonParam } = await searchParams;
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);

  const { data: group } = check(await supabase.from("groups").select("id, name, color").eq("id", id).eq("kind", kind).maybeSingle());
  if (!group) notFound();

  const [settings, seasons, locations] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    getLocations(supabase),
  ]);
  const seasonId = resolveSeason(seasons, seasonParam, settings.active_season_id);

  const { data: entries } = seasonId
    ? check(
        await supabase
          .from("group_schedule_entries")
          .select("id, weekday, start_time, end_time, title, location_id, location:locations(name, color)")
          .eq("group_id", id)
          .eq("season_id", seasonId),
      )
    : { data: [] };

  const backHref = seasonId ? `${path}/${id}?season=${seasonId}` : `${path}/${id}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={backHref} className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          <Dot color={group.color} />
          {group.name}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{t(`${ns}.plan.title`)}</h1>
        <Link href={backHref} className={`${btn.primary} ms-auto`}>
          <Check aria-hidden />
          {t("common.done")}
        </Link>
      </div>

      <Card title={t("groups.weeklyPlan")}>
        {seasons.length === 0 || !seasonId ? (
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
            <SeasonTabs
              seasons={seasons}
              current={seasonId}
              activeId={settings.active_season_id}
              basePath={`${path}/${id}/plan`}
            />
            {seasonId !== settings.active_season_id && (
              <p className="mb-3 text-sm text-mute">{t("groups.plan.inactiveSeason")}</p>
            )}
            <PlanEditor
              key={seasonId}
              entries={entries.map((e) => planEntryFromRow(e))}
              locations={locations}
              actions={{
                add: addGroupEntries.bind(null, id, seasonId),
                update: updateGroupEntry,
                remove: deleteGroupEntry,
              }}
              defaultTitle={group.name}
            />
          </>
        )}
      </Card>
    </div>
  );
}
