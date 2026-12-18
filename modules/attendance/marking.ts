// Marking a Roll call, the pure part (client-safe): what tapping a student's name does, which mark
// the other-marks button holds, and how far a Roll call is. Unmarked (no mark) is a state of its own, never a mark.
import type { MarkKey } from "./lists";

type Mark = { id: number; retiredAt: string | null };

/**
 * The next mark in list order (stepping a Cell on the Report's matrix): from unmarked, the first active mark; from a mark, the
 * next active one in list order; after the last, unmarked again. A retired mark steps on to the
 * next active mark after it, and a mark not in `marks` starts over.
 */
export function nextMark(current: number | null, marks: readonly Mark[]): number | null {
  const at = current === null ? -1 : marks.findIndex((m) => m.id === current);
  return marks.slice(at + 1).find((m) => m.retiredAt === null)?.id ?? null;
}

/** A mark with its seeded key (`present`, `absent`, `excused`, or none for an added mark). */
type KeyedMark = Mark & { key: MarkKey | null };

/**
 * Present and absent, which always come first and second in the list; every other mark (excused
 * included) is an "other mark", identified by key, not position.
 */
export const isPinnedMark = (mark: { key: MarkKey | null }) => mark.key === "present" || mark.key === "absent";

/**
 * The mark tapping a student's name in a Roll call gives (docs/modules/attendance.md, "Roll call
 * mark"): present, then absent, then unmarked, then present again. Any other mark (retired or no
 * longer in `marks` included) goes to present; the name never gives another mark.
 */
export function nameTapMark(current: number | null, marks: readonly KeyedMark[]): number | null {
  const id = (key: MarkKey) => marks.find((m) => m.key === key)?.id ?? null;
  if (current === null) return id("present");
  if (current === id("present")) return id("absent");
  if (current === id("absent")) return null;
  return id("present");
}

/**
 * The other mark a row holds, shown pressed on its other-marks button (a retired one included);
 * `null` when the row is unmarked, present or absent.
 */
export function heldOtherMark<M extends KeyedMark>(current: number | null, marks: readonly M[]): M | null {
  return marks.find((m) => m.id === current && !isPinnedMark(m)) ?? null;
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

/**
 * The student "Next unmarked" goes to: the first unmarked one after `after` (the student in focus)
 * in `rows`' order, wrapping around to the start; from no student (or one no longer listed), the
 * first unmarked one. `after` itself counts last, so a lone unmarked student in focus stays put.
 * `null` when every student is marked.
 */
export function nextUnmarked(
  rows: readonly { studentId: number; markId: number | null }[],
  after: number | null,
): number | null {
  const at = rows.findIndex((r) => r.studentId === after);
  const ordered = [...rows.slice(at + 1), ...rows.slice(0, at + 1)];
  return ordered.find((r) => r.markId === null)?.studentId ?? null;
}

/** How long a student's note in a Roll call may be (the database checks it too). */
export const NOTE_MAX = 200;

/** The most characters a mark's code may have (the database checks it too). */
const MARK_CODE_MAX = 2;

// What a code is made of: letters and decimal digits, the characters `[[:alnum:]]` matches under
// the ICU collation the database checks codes with (20270107000000_attendance_mark_codes.sql).
// Not `\p{N}`: `²` and `½` are numbers but not digits, and the database refuses them.
const CODE_CHAR = String.raw`[\p{L}\p{Nd}]`;
const CODE = new RegExp(`^${CODE_CHAR}{1,${MARK_CODE_MAX}}$`, "u");
const WORD = new RegExp(`${CODE_CHAR}+`, "gu");

/**
 * `value` as a mark's code: trimmed, lowercased and composed (NFC, so a look-alike spelling is the
 * same code), or `null` when that isn't 1–2 letters or digits. The database checks the same rule.
 */
export function markCode(value: string): string | null {
  const code = value.trim().toLowerCase().normalize("NFC");
  return CODE.test(code) ? code : null;
}

/**
 * The code suggested for a mark called `name`: its first letter; when that's taken, its first two
 * letters (the initials of a name of two or more words); when that's taken too, nothing. `taken`
 * holds the codes other marks have, compared ignoring case. Letters here are any letters or digits.
 */
export function suggestMarkCode(name: string, taken: readonly string[]): string {
  const words = (name.normalize("NFC").toLowerCase().match(WORD) ?? []).map((w) => [...w]);
  if (words.length === 0) return "";
  const used = new Set(taken.map((c) => c.trim().toLowerCase()));
  const first = words[0][0];
  const two = words.length >= 2 ? first + words[1][0] : words[0].slice(0, 2).join("");
  return [first, two].find((c) => !used.has(c)) ?? "";
}
