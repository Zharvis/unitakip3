// Schedules' Group summaries (its registry entry's groupSummaries): what the Groups and Clubs
// lists show on each card about that Group or Club's active plan and Archived plans, and its next
// session (groupNextSessions).
import "server-only";
import { check } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase as Client } from "@/lib/supabase";
import { nextSessionText } from "./next-session";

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

/**
 * The next session of each of the given Groups or Clubs, from its active plan's entries and `now`
 * ("Wed 18:00 · Music room"). Groups or Clubs without entries, or not visible under RLS, are left out.
 */
export async function groupNextSessions(
  supabase: Client,
  i18n: I18n,
  groupIds: readonly number[],
  now: Date = new Date(),
): Promise<Map<number, string>> {
  const ids = [...new Set(groupIds)];
  const sessions = new Map<number, string>();
  for (let i = 0; i < ids.length; i += ID_CHUNK_SIZE) {
    const { data } = check(
      await supabase
        .from("group_schedule_entries")
        .select("group_id, weekday, start_time, location:locations(name)")
        .in("group_id", ids.slice(i, i + ID_CHUNK_SIZE)),
    );
    const byGroup = new Map<number, { weekday: number; start_time: string; location: string }[]>();
    for (const e of data) {
      const list = byGroup.get(e.group_id) ?? [];
      list.push({ weekday: e.weekday, start_time: e.start_time, location: e.location.name });
      byGroup.set(e.group_id, list);
    }
    for (const [id, entries] of byGroup) {
      const text = nextSessionText(i18n, entries, now);
      if (text) sessions.set(id, text);
    }
  }
  return sessions;
}
