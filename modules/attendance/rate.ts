// The Attendance rate (docs/CONTEXT.md, "Attendance rate" and "Mark weight"; ADR 0010): one
// student's attendance over a period, from their count per mark and the marks' current weights.
// Pure and client-safe.
//
//   import { rate } from "@/modules/attendance/rate";
//   const r = rate(row.counts, marks); // { rate: 92.6, counted: 27 } or null

/** A mark's weight: a whole percentage (0–100, in steps of 5), or null for Not counted. */
export type Weighted = { id: number; weight: number | null };

/** A student's rate in percent (unrounded, 0–100) and how many Roll calls counted toward it. */
export type Rate = { rate: number; counted: number };

/**
 * The rate from `counts` (mark id → how often the student got it; unmarked is never in it): the
 * sum of the weights of the counted marks over how many there are. Not counted marks, and marks
 * not in `marks`, are left out on both sides. Null when nothing counted.
 */
export function rate(counts: Readonly<Record<number, number>>, marks: readonly Weighted[]): Rate | null {
  const weights = new Map(marks.map((m) => [m.id, m.weight]));
  let sum = 0;
  let counted = 0;
  for (const [id, n] of Object.entries(counts)) {
    const weight = weights.get(Number(id));
    if (weight === null || weight === undefined || n <= 0) continue;
    sum += weight * n;
    counted += n;
  }
  return counted === 0 ? null : { rate: sum / counted, counted };
}

/**
 * Orders students by Attendance rate for the Report's rate sort: lowest first (the unrounded
 * rate decides), students with no rate last, ties by name with `compare`.
 *
 *   rows.toSorted(byRate(f.compare))
 */
export function byRate(compare: (a: string, b: string) => number) {
  return (a: { name: string; rate: Rate | null }, b: { name: string; rate: Rate | null }): number => {
    const missing = (a.rate === null ? 1 : 0) - (b.rate === null ? 1 : 0);
    if (missing !== 0) return missing;
    const diff = a.rate && b.rate ? a.rate.rate - b.rate.rate : 0;
    return diff !== 0 ? diff : compare(a.name, b.name);
  };
}

/** How the Report orders the students in each Group section: by name (the default) or by rate. */
export type ReportSort = "name" | "rate";

/** The Report's sort from its `?sort=` search param: "rate" only when asked for, else "name". */
export function reportSort(value: string | string[] | undefined): ReportSort {
  return (Array.isArray(value) ? value[0] : value) === "rate" ? "rate" : "name";
}
