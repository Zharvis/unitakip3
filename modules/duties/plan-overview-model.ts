// Pure types and helpers for the Student Duties page (`/me/duties`): the whole active Duty plan,
// listed by Duty under Duty area headings, the caller's own entries flagged (docs/CONTEXT.md, "Duty").
import type { I18n } from "@/lib/i18n/core";

export type OverviewAssignee = {
  firstName: string;
  lastName: string;
  isMe: boolean;
};

/** One row of `duty_plan_overview()`: an active Duty type on the active Duty plan. */
export type OverviewDuty = {
  dutyTypeId: number;
  dutyName: string;
  dutyDescription: string | null;
  areaId: number;
  areaName: string;
  assignees: readonly OverviewAssignee[];
};

export type OverviewArea = {
  areaId: number;
  areaName: string;
  duties: readonly OverviewDuty[];
};

export type DutyPlanOverview = {
  planTitle: string | null;
  publishedAt: string | null;
  areas: readonly OverviewArea[];
};

/**
 * Extracts strictly `{ firstName, lastName, isMe }` from the JSONB `assignees` array returned by
 * `duty_plan_overview()`, dropping malformed entries and any unexpected keys.
 */
export function parseAssignees(raw: unknown): OverviewAssignee[] {
  if (!Array.isArray(raw)) return [];
  const out: OverviewAssignee[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.first_name === "string" && typeof record.last_name === "string") {
      out.push({ firstName: record.first_name, lastName: record.last_name, isMe: record.is_me === true });
    }
  }
  return out;
}

/**
 * Groups Duties (already in canonical order) under their Duty area, keeping area order as the
 * order areas first appear in.
 */
export function groupOverviewByArea(duties: readonly OverviewDuty[]): OverviewArea[] {
  const areas: { areaId: number; areaName: string; duties: OverviewDuty[] }[] = [];
  const byId = new Map<number, (typeof areas)[number]>();
  for (const duty of duties) {
    let area = byId.get(duty.areaId);
    if (!area) {
      area = { areaId: duty.areaId, areaName: duty.areaName, duties: [] };
      byId.set(duty.areaId, area);
      areas.push(area);
    }
    area.duties.push(duty);
  }
  return areas;
}

/** True when the caller is on at least one Duty of the plan. */
export function hasOwnDuty(overview: DutyPlanOverview): boolean {
  return overview.areas.some((area) => area.duties.some((duty) => duty.assignees.some((a) => a.isMe)));
}

/**
 * Sorts assignees the way staff views sort Students (`common.sortName` + `i18n.f.compare`) and
 * formats each as `common.fullName`, keeping the caller's flag.
 */
export function formatAssignees(
  assignees: readonly OverviewAssignee[],
  i18n: Pick<I18n, "t" | "f">,
): { name: string; isMe: boolean }[] {
  const { t, f } = i18n;
  return assignees
    .toSorted((a, b) =>
      f.compare(
        t("common.sortName", { first: a.firstName, last: a.lastName }),
        t("common.sortName", { first: b.firstName, last: b.lastName }),
      ),
    )
    .map((a) => ({ name: t("common.fullName", { first: a.firstName, last: a.lastName }), isMe: a.isMe }));
}
