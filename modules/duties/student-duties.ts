// Server-only Student-account Duties reads (ADR 0006; docs/CONTEXT.md, "Duty").
//
// Both reads go through narrow `security definer` RPCs (`my_duties()` and `duty_plan_overview()`)
// that resolve the signed-in caller via `current_student_id()` and expose only active-plan data
// for active Students, without widening RLS on `students` or Duties tables:
// - `myDuties`: the caller's own active Duty names for the Student Home tile.
// - `dutyPlanOverview`: the whole active Duty plan for `/me/duties`, grouped by Duty area in
//   canonical order with locale-formatted, sorted assignees, own-Duty highlight flags, and the
//   caller's own Duties with their partners (derived from the same rows: no extra read).
import "server-only";
import { check } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";
import type { Supabase } from "@/lib/supabase";
import { groupByDutyArea } from "./duty-order";
import type { DutyKind } from "./duty-types-validation";

/** One of the caller's own active Duties, for the Student Home tile. */
export type MyDuty = {
  dutyTypeId: number;
  dutyName: string;
  kind: DutyKind;
};

/** One formatted active Student assigned to a Duty on `/me/duties`. */
export type OverviewAssignee = {
  name: string;
  isMe: boolean;
};

/** One active Duty type on the active Duty plan as `/me/duties` renders it. */
export type OverviewDuty = {
  dutyTypeId: number;
  dutyName: string;
  dutyDescription: string | null;
  kind: DutyKind;
  assignees: readonly OverviewAssignee[];
  isMine: boolean;
};

export type OverviewArea = {
  /** Null for the final group of Reps. */
  areaId: number | null;
  areaName: string | null;
  duties: readonly OverviewDuty[];
};

/** One of the caller's own Duties (or Reps) for the lines atop `/me/duties`, with the others on it. */
export type OwnDuty = {
  dutyTypeId: number;
  dutyName: string;
  /** Full names of the other active Students on this Duty, sorted as on the card. */
  partners: readonly string[];
};

export type DutyPlanOverview = {
  planTitle: string | null;
  publishedAt: string | null;
  /** The caller's Duties in canonical order, Reps excluded; empty when they hold none. */
  ownDuties: readonly OwnDuty[];
  /** The caller's Reps in Rep order, for their own line; empty when they hold none. */
  ownReps: readonly OwnDuty[];
  areas: readonly OverviewArea[];
};

type RawAssignee = {
  firstName: string;
  lastName: string;
  isMe: boolean;
};

/**
 * Extracts strictly `{ firstName, lastName, isMe }` entries from the JSONB `assignees` array
 * returned by `duty_plan_overview()`, dropping malformed entries and any unexpected keys.
 */
function parseAssignees(raw: unknown): RawAssignee[] {
  if (!Array.isArray(raw)) return [];
  const out: RawAssignee[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.first_name === "string" && typeof record.last_name === "string") {
      out.push({ firstName: record.first_name, lastName: record.last_name, isMe: record.is_me === true });
    }
  }
  return out;
}

/** Formats raw assignees as `common.fullName` and sorts them locale-aware (`i18n.f.compare`). */
function formatAssignees(
  entries: readonly RawAssignee[],
  { t, f }: Pick<I18n, "t" | "f">,
): OverviewAssignee[] {
  return entries
    .map((entry) => ({
      name: t("common.fullName", { first: entry.firstName, last: entry.lastName }),
      isMe: entry.isMe,
    }))
    .toSorted((a, b) => f.compare(a.name, b.name));
}

/** The database's `kind` text as a Duty kind (anything but `rep` reads as a Duty). */
const toKind = (kind: string): DutyKind => (kind === "rep" ? "rep" : "duty");

/**
 * The signed-in active Student account's active Duties in canonical Duty order, or an empty array
 * when no active Duty plan exists, the Student has no Duties, or the caller is not a linked active
 * Student account.
 */
export async function myDuties(supabase: Supabase): Promise<MyDuty[]> {
  const { data } = check(await supabase.rpc("my_duties"));
  return (data ?? []).map((row) => ({
    dutyTypeId: Number(row.duty_type_id),
    dutyName: row.duty_name,
    kind: toKind(row.kind),
  }));
}

/**
 * The active Duty plan as the signed-in active Student account sees it, or `null` when no Duty plan
 * is active or the caller is not a linked active Student account.
 */
export async function dutyPlanOverview(
  supabase: Supabase,
  i18n: Pick<I18n, "t" | "f">,
): Promise<DutyPlanOverview | null> {
  const { data } = check(await supabase.rpc("duty_plan_overview"));
  const rows = data ?? [];
  if (rows.length === 0) return null;

  const { groups } = groupByDutyArea(
    rows,
    (row) => ({ areaId: row.area_id === null ? null : Number(row.area_id), areaName: row.area_name }),
    { preserveInputOrder: true },
  );

  const areas: OverviewArea[] = groups.map((group) => ({
    areaId: group.areaId,
    areaName: group.areaName,
    duties: group.items.map((row) => {
      const assignees = formatAssignees(parseAssignees(row.assignees), i18n);
      return {
        dutyTypeId: Number(row.duty_type_id),
        dutyName: row.duty_name,
        dutyDescription: row.duty_description ?? null,
        kind: toKind(row.kind),
        assignees,
        isMine: assignees.some((a) => a.isMe),
      };
    }),
  }));

  const own = areas.flatMap((area) => area.duties.filter((duty) => duty.isMine));
  const toOwn = (duty: OverviewDuty): OwnDuty => ({
    dutyTypeId: duty.dutyTypeId,
    dutyName: duty.dutyName,
    partners: duty.assignees.filter((a) => !a.isMe).map((a) => a.name),
  });

  return {
    planTitle: rows[0].plan_title ?? null,
    publishedAt: rows[0].published_at ?? null,
    ownDuties: own.filter((duty) => duty.kind === "duty").map(toOwn),
    ownReps: own.filter((duty) => duty.kind === "rep").map(toOwn),
    areas,
  };
}
