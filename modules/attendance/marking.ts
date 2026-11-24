// Marking a Roll call, the pure part (client-safe): what tapping a student's name does, and how
// far a Roll call is. Unmarked (no mark) is a state of its own, never a mark.

type Mark = { id: number; retiredAt: string | null };

/**
 * The mark tapping a student's name gives: from unmarked, the first active mark; from a mark, the
 * next active one in list order; after the last, unmarked again. A retired mark steps on to the
 * next active mark after it, and a mark not in `marks` starts over.
 */
export function nextMark(current: number | null, marks: readonly Mark[]): number | null {
  const at = current === null ? -1 : marks.findIndex((m) => m.id === current);
  return marks.slice(at + 1).find((m) => m.retiredAt === null)?.id ?? null;
}

export type Progress = {
  total: number;
  marked: number;
  unmarked: number;
  /** Each mark with a count, in list order (retired ones included). */
  perMark: { markId: number; count: number }[];
};

/** How far a Roll call is: its students, how many are marked, and the count per mark. */
export function progress(rows: readonly { markId: number | null }[], marks: readonly Mark[]): Progress {
  const counts = new Map<number, number>();
  for (const { markId } of rows) if (markId !== null) counts.set(markId, (counts.get(markId) ?? 0) + 1);
  const marked = [...counts.values()].reduce((a, b) => a + b, 0);
  return {
    total: rows.length,
    marked,
    unmarked: rows.length - marked,
    perMark: marks.filter((m) => counts.has(m.id)).map((m) => ({ markId: m.id, count: counts.get(m.id)! })),
  };
}

/** How long a student's note in a Roll call may be (the database checks it too). */
export const NOTE_MAX = 200;
