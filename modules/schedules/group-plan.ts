// The active weekly plan and Archived plans of a Group or Club (see docs/CONTEXT.md, "Group plan",
// "Club plan", and "Archived plan"): reading and editing active Plan entries directly, reading
// immutable Archived plans newest-first, and atomically archiving or activating plans.
//
//   import * as groupPlan from "@/modules/schedules/group-plan";
//   const entries = await groupPlan.of(supabase, groupId);
//   const archives = await groupPlan.archives(supabase, groupId);
//
// Every function takes the caller's Supabase client and does no role checks: RLS decides who may
// read and change Group and Club plans. Ids and entries may come straight from a client (Server
// Action arguments): they are checked here.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Database } from "@/lib/database.types";
import {
  ARCHIVE_NAME_MAX,
  type PlanEntry,
  parsePlanEntries,
  parsePlanEntry,
  planEntryFromRow,
} from "@/modules/schedules/plan-entry";

type Client = SupabaseClient<Database>;

/** Most entries one add may have: the plan editor adds one per ticked weekday. */
const MAX_ADD = 7;

/** A Group or Club plan entry as read: a Plan entry with its row id and Location. */
export type GroupPlanEntry = PlanEntry & {
  id: number;
  location_id: number;
  location: { name: string; color: string | null } | null;
};

/** One immutable Archived plan of a Group or Club, with its read-only entries in weekday/time order. */
export type GroupPlanArchive = {
  id: number;
  group_id: number;
  name: string | null;
  archived_at: string;
  entry_count: number;
  entries: GroupPlanEntry[];
};

// ── Reads ────────────────────────────────────────────────────

/** The Group or Club's active plan entries, in weekday and start-time order, times as "HH:mm". */
export async function of(supabase: Client, groupId: number): Promise<GroupPlanEntry[]> {
  const { data } = check(
    await supabase
      .from("group_schedule_entries")
      .select("id, weekday, start_time, end_time, title, location_id, location:locations(name, color)")
      .eq("group_id", idArg(groupId))
      .order("weekday")
      .order("start_time"),
  );
  return data.map((row) => planEntryFromRow(row));
}

/** The Group or Club's Archived plans, newest first (`archived_at desc, id desc`), with read-only entries. */
export async function archives(supabase: Client, groupId: number): Promise<GroupPlanArchive[]> {
  const { data } = check(
    await supabase
      .from("group_plan_archives")
      .select(
        "id, group_id, name, archived_at, entries:group_plan_archive_entries(id, weekday, start_time, end_time, title, location_id, location:locations(name, color))",
      )
      .eq("group_id", idArg(groupId))
      .order("archived_at", { ascending: false })
      .order("id", { ascending: false }),
  );
  return data.map((row) => {
    const entries = row.entries
      .map((entry) => planEntryFromRow(entry))
      .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time) || a.id - b.id);
    return {
      id: row.id,
      group_id: row.group_id,
      name: row.name,
      archived_at: row.archived_at,
      entry_count: entries.length,
      entries,
    };
  });
}

// ── Commands ─────────────────────────────────────────────────

/** Adds entries to a Group or Club's active plan, at most one per weekday. */
export async function add(
  supabase: Client,
  groupId: number,
  entries: unknown,
  locationId: number | null,
): Promise<void> {
  const owner = { group_id: idArg(groupId), location_id: idArg(locationId) };
  const rows = parsePlanEntries(entries, { max: MAX_ADD }).map((e) => ({ ...owner, ...e }));
  const { error } = await supabase.from("group_schedule_entries").insert(rows);
  throwFor(error, { "23503": "errors.invalidSelection" });
}

/** Replaces one Group or Club plan entry. */
export async function update(
  supabase: Client,
  entryId: number,
  entry: unknown,
  locationId: number | null,
): Promise<void> {
  const { error } = await supabase
    .from("group_schedule_entries")
    .update({ ...parsePlanEntry(entry), location_id: idArg(locationId) })
    .eq("id", idArg(entryId));
  throwFor(error, { "23503": "errors.invalidSelection" });
}

/** Deletes one Group or Club plan entry. */
export async function remove(supabase: Client, entryId: number): Promise<void> {
  check(await supabase.from("group_schedule_entries").delete().eq("id", idArg(entryId)));
}

/** Outcome of activating an Archived plan into a Group or Club's active plan. */
export type ActivateArchiveResult = {
  activatedEntries: number;
  outgoingArchiveId: number | null;
};

/**
 * Atomically snapshots a Group or Club's non-empty active plan into an immutable Archived plan and
 * clears the active timetable. Returns the new Archived plan's id.
 */
export async function archive(supabase: Client, groupId: number, name?: string | null): Promise<number> {
  const id = idArg(groupId);
  const trimmed = parseArchiveName(name);
  const { data, error } = await supabase.rpc("archive_group_plan", {
    p_group: id,
    p_name: trimmed ?? undefined,
  });
  if (error?.code === "22023") throw new UserError("errors.archiveNameTooLong", { max: ARCHIVE_NAME_MAX });
  throwFor(error, {
    "23503": "errors.invalidSelection",
    "55000": "errors.emptyPlanArchive",
  });
  if (typeof data !== "number") throw new Error("archive_group_plan returned no id");
  return data;
}

/**
 * Atomically activates an Archived plan into its Group or Club's active plan. If the active plan
 * currently has entries, it is archived first (with optional `outgoingName`, or archive-date
 * fallback when blank/null). The source Archived plan remains untouched.
 */
export async function activate(
  supabase: Client,
  archiveId: number,
  outgoingName?: string | null,
): Promise<ActivateArchiveResult> {
  const id = idArg(archiveId);
  const trimmed = parseArchiveName(outgoingName);
  const { data, error } = await supabase.rpc("activate_group_plan_archive", {
    p_archive: id,
    p_outgoing_name: trimmed ?? undefined,
  });
  if (error?.code === "22023") throw new UserError("errors.archiveNameTooLong", { max: ARCHIVE_NAME_MAX });
  throwFor(error, {
    "23503": "errors.invalidSelection",
  });
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("activate_group_plan_archive returned invalid payload");
  }
  const { activated_entries, outgoing_archive_id } = data as Record<string, unknown>;
  if (
    typeof activated_entries !== "number" ||
    (outgoing_archive_id !== null && typeof outgoing_archive_id !== "number")
  ) {
    throw new Error("activate_group_plan_archive returned invalid payload");
  }
  return {
    activatedEntries: activated_entries,
    outgoingArchiveId: outgoing_archive_id,
  };
}

/** Updates an Archived plan's optional name (trimmed, blank → null, max 120 chars). */
export async function renameArchive(supabase: Client, archiveId: number, name: string | null): Promise<void> {
  const id = idArg(archiveId);
  const trimmed = parseArchiveName(name);
  const { data, error } = await supabase
    .from("group_plan_archives")
    .update({ name: trimmed })
    .eq("id", id)
    .select("id");
  if (error?.code === "23514") throw new UserError("errors.archiveNameTooLong", { max: ARCHIVE_NAME_MAX });
  throwFor(error, {});
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Permanently deletes an Archived plan and its immutable entry snapshot. */
export async function deleteArchive(supabase: Client, archiveId: number): Promise<void> {
  const id = idArg(archiveId);
  const { data, error } = await supabase.from("group_plan_archives").delete().eq("id", id).select("id");
  throwFor(error, {});
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

function parseArchiveName(name?: string | null): string | null {
  if (name === undefined || name === null) return null;
  if (typeof name !== "string") throw new UserError("errors.invalidSelection");
  const trimmed = name.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > ARCHIVE_NAME_MAX) throw new UserError("errors.archiveNameTooLong", { max: ARCHIVE_NAME_MAX });
  return trimmed;
}
