import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getLocations, getSeasons, getSettings } from "@/lib/data";
import { Card, Dot, Empty, backLink, btn } from "@/components/ui";
import { PlanEditor } from "@/components/plan-editor";
import { addGroupEntries, deleteGroupEntry, updateGroupEntry } from "../../actions";
import { SeasonTabs, resolveSeason } from "../../season-tabs";

export const metadata: Metadata = { title: "Edit group plan" };

type Props = PageProps<"/groups/[id]/plan">;

export default function EditGroupPlanPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <EditGroupPlan params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function EditGroupPlan({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const { season: seasonParam } = await searchParams;
  const { supabase } = await requireStaff();

  const { data: group } = check(await supabase.from("groups").select("id, name, color").eq("id", id).maybeSingle());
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

  const backHref = seasonId ? `/groups/${id}?season=${seasonId}` : `/groups/${id}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={backHref} className={backLink}>
          <ArrowLeft className="size-4" aria-hidden />
          <Dot color={group.color} />
          {group.name}
        </Link>
        <h1 className="text-2xl font-semibold">Edit group plan</h1>
        <Link href={backHref} className={`${btn.primary} ml-auto`}>
          <Check aria-hidden />
          Done
        </Link>
      </div>

      <Card title="Weekly plan per season">
        {seasons.length === 0 || !seasonId ? (
          <Empty>
            No seasons yet. An admin can add them in <Link href="/settings" className="underline">Settings</Link>.
          </Empty>
        ) : (
          <>
            <SeasonTabs
              seasons={seasons}
              current={seasonId}
              activeId={settings.active_season_id}
              basePath={`/groups/${id}/plan`}
            />
            {seasonId !== settings.active_season_id && (
              <p className="mb-3 text-sm text-slate-500">
                You’re editing a season that isn’t active. The board won’t use it until that season is switched on.
              </p>
            )}
            <PlanEditor
              key={seasonId}
              entries={entries}
              locations={locations}
              owner={{ group_id: id, season_id: seasonId }}
              addAction={addGroupEntries}
              updateAction={updateGroupEntry}
              deleteAction={deleteGroupEntry}
              defaultTitle={group.name}
            />
          </>
        )}
      </Card>
    </div>
  );
}
