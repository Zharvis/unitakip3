// Schedules' Group summaries (its registry entry's groupSummaries): what the Groups and Clubs
// lists show on each card about that Group or Club's active plan and Archived plans.
import "server-only";
import { check } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase as Client } from "@/lib/supabase";

const ID_CHUNK_SIZE = 200;

/**
 * Schedules' summary parts for the given Groups or Clubs: the active plan's entry count (or
 * "No active plan" when empty), plus the Archived plan count when at least one exists.
 * Groups or Clubs not visible under RLS are left out.
 */
export async function groupSummaries(
  supabase: Client,
  { t }: I18n,
  groupIds: readonly number[],
): Promise<Map<number, string[]>> {
  const ids = [...new Set(groupIds)];
  const summaries = new Map<number, string[]>();
  if (ids.length === 0) return summaries;

  for (let i = 0; i < ids.length; i += ID_CHUNK_SIZE) {
    const { data } = check(
      await supabase
        .from("groups")
        .select("id, group_schedule_entries(count), group_plan_archives(count)")
        .in("id", ids.slice(i, i + ID_CHUNK_SIZE)),
    );
    for (const g of data) {
      const entries = g.group_schedule_entries[0]?.count ?? 0;
      const archived = g.group_plan_archives[0]?.count ?? 0;
      const parts = [t("groups.entryCount", { count: entries })];
      if (archived > 0) parts.push(t("groups.archivedCount", { count: archived }));
      summaries.set(g.id, parts);
    }
  }
  return summaries;
}
