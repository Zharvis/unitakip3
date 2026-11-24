// What confirming a Uni plan submission would change: the submitted entries compared with the
// Student's Uni plan as it is now. Entries have no identity across the two (a submission is a
// whole new plan), so they are paired by content:
//
// 1. identical entries (weekday, times, title) are unchanged;
// 2. of the rest, entries on the same weekday are paired as "changed", preferring the same times
//    (the title changed), then the same title with overlapping times, then any overlapping times;
// 3. whatever is left over is added (only in the submission) or removed (only in the plan).

import type { PlanEntry } from "@/modules/schedules/plan-entry";

export type UniPlanDiff<E extends PlanEntry> = {
  added: E[];
  removed: E[];
  changed: { from: E; to: E }[];
  unchanged: E[];
};

const order = (a: PlanEntry, b: PlanEntry) =>
  a.weekday - b.weekday || a.start_time.localeCompare(b.start_time) || a.end_time.localeCompare(b.end_time);

const sameTimes = (a: PlanEntry, b: PlanEntry) => a.start_time === b.start_time && a.end_time === b.end_time;
const overlap = (a: PlanEntry, b: PlanEntry) => a.start_time < b.end_time && b.start_time < a.end_time;
const sameTitle = (a: PlanEntry, b: PlanEntry) => (a.title ?? "") === (b.title ?? "");

const PAIRINGS: ((a: PlanEntry, b: PlanEntry) => boolean)[] = [
  (a, b) => sameTimes(a, b) && sameTitle(a, b),
  sameTimes,
  (a, b) => sameTitle(a, b) && overlap(a, b),
  overlap,
];

/** Compares the current Uni plan with a submitted one. Each list is ordered by weekday and time. */
export function diffUniPlan<E extends PlanEntry>(current: E[], submitted: E[]): UniPlanDiff<E> {
  let removed = [...current].sort(order);
  let added = [...submitted].sort(order);
  const pairs: { from: E; to: E }[][] = PAIRINGS.map(() => []);

  PAIRINGS.forEach((matches, i) => {
    const left: E[] = [];
    for (const from of removed) {
      const j = added.findIndex((to) => to.weekday === from.weekday && matches(from, to));
      if (j === -1) {
        left.push(from);
      } else {
        pairs[i].push({ from, to: added[j] });
        added = added.toSpliced(j, 1);
      }
    }
    removed = left;
  });

  const [identical, ...rest] = pairs;
  return {
    added,
    removed,
    changed: rest.flat().sort((a, b) => order(a.to, b.to)),
    unchanged: identical.map((p) => p.to),
  };
}
