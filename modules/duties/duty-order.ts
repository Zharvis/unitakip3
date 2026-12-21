// Canonical Duty order (Ticket #159; see **Duty type** in docs/CONTEXT.md): Duty area order first, then Duty
// type order within the area, then every Rep (no Duty area) in Rep order. Pure and client-safe. The SQL functions keep their own matching
// ORDER BY (ar.position, ar.name, ar.id, dt.position, dt.name, dt.id), a left join to the area putting
// Reps last (nulls last); an integration test
// guards against drift.
import type { DutyType } from "./duty-types-validation";

/** The fields canonical Duty order reads. */
export type DutyOrderKey = Pick<
  DutyType,
  "areaPosition" | "areaName" | "areaId" | "position" | "name" | "id"
>;

/** The fields grouping already-ordered items by Duty area reads. */
export type DutyAreaKey = Pick<DutyOrderKey, "areaId" | "areaName">;

// Names tie-break the way the database's en_US collation orders them (case-insensitive first), not
// by code unit. Positions rarely tie, so this only decides the edge cases.
const compareText = new Intl.Collator("en-US").compare;

/**
 * Compares two Duty types by (area position, area name, area id, position, name, id), Reps (no
 * Duty area) after every area.
 */
export function compareDutyOrder(a: DutyOrderKey, b: DutyOrderKey): number {
  if (a.areaId === null || b.areaId === null) {
    if (a.areaId !== b.areaId) return a.areaId === null ? 1 : -1;
    return a.position - b.position || compareText(a.name, b.name) || a.id - b.id;
  }
  return (
    (a.areaPosition ?? 0) - (b.areaPosition ?? 0) ||
    compareText(a.areaName ?? "", b.areaName ?? "") ||
    a.areaId - b.areaId ||
    a.position - b.position ||
    compareText(a.name, b.name) ||
    a.id - b.id
  );
}

/** A new array of `items` in canonical Duty order; `getDutyType` defaults to the item itself. */
export function sortByDutyOrder<T extends DutyOrderKey>(items: readonly T[]): T[];
export function sortByDutyOrder<T>(items: readonly T[], getDutyType: (item: T) => DutyOrderKey): T[];
export function sortByDutyOrder<T>(
  items: readonly T[],
  getDutyType: (item: T) => DutyOrderKey = (item) => item as DutyOrderKey,
): T[] {
  return items.toSorted((a, b) => compareDutyOrder(getDutyType(a), getDutyType(b)));
}

export type DutyAreaGroup<T> = {
  /** Null for the final group of Reps. */
  areaId: number | null;
  areaName: string | null;
  items: readonly T[];
};

/** A Duty-area group's key, for React keys and element ids: its area id, or "reps" for the Reps. */
export const dutyAreaKey = (group: Pick<DutyAreaKey, "areaId">): string =>
  group.areaId === null ? "reps" : String(group.areaId);

/** A Duty-area group's heading: its area's name, or the Reps heading for the Reps. */
export const dutyAreaHeading = (
  group: Pick<DutyAreaKey, "areaName">,
  t: (key: "duties.reps.heading") => string,
): string => group.areaName ?? t("duties.reps.heading");

export type GroupedByDutyArea<T> = {
  groups: readonly DutyAreaGroup<T>[];
  /** True only when 2+ distinct Duty areas have items (hides headers on single-area views). */
  showHeaders: boolean;
};

/**
 * Groups items by Duty area, omitting empty areas; Reps come out as one final group with a
 * null area. Groups and items come out in canonical Duty
 * order whatever the input order. With `preserveInputOrder`, groups appear in first-seen order and
 * items keep the caller's order instead (so pre-ordered SQL rows or the Draft cell picker's search
 * ranking need only an area id and name). `showHeaders` is true only when 2+ Duty areas have items.
 */
export function groupByDutyArea<T>(
  items: readonly T[],
  getDutyType: (item: T) => DutyAreaKey,
  options: { preserveInputOrder: true },
): GroupedByDutyArea<T>;
export function groupByDutyArea<T>(
  items: readonly T[],
  getDutyType: (item: T) => DutyOrderKey,
  options?: { preserveInputOrder?: false },
): GroupedByDutyArea<T>;
export function groupByDutyArea<T>(
  items: readonly T[],
  getDutyType: (item: T) => DutyOrderKey | DutyAreaKey,
  options: { preserveInputOrder?: boolean } = {},
): GroupedByDutyArea<T> {
  const ordered = options.preserveInputOrder
    ? items
    : sortByDutyOrder(items, getDutyType as (item: T) => DutyOrderKey);
  const buckets = new Map<number | null, { areaId: number | null; areaName: string | null; items: T[] }>();
  for (const item of ordered) {
    const { areaId, areaName } = getDutyType(item);
    let bucket = buckets.get(areaId);
    if (!bucket) {
      bucket = { areaId, areaName, items: [] };
      buckets.set(areaId, bucket);
    }
    bucket.items.push(item);
  }
  const groups = [...buckets.values()];
  return { groups, showHeaders: groups.length > 1 };
}
