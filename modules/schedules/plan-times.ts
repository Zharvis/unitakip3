// Minute arithmetic for Plan entry times ("HH:mm", same day), as the plan editor needs it to
// step, drag and draw an entry. The rules for a valid entry stay in plan-entry.ts.

/** The last minute an entry can end at (23:59): entries don't cross midnight. */
export const DAY_END = 23 * 60 + 59;
/** The editor's time step in minutes: step buttons, drags and the shortest drawn entry. */
export const STEP = 15;

export const toMin = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const fromMin = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(Math.round(minutes % 60)).padStart(2, "0")}`;

/** A range of minutes as valid entry times: inside the day and at least one step long. */
export function timesOf(startMin: number, endMin: number) {
  const start = Math.max(0, Math.min(startMin, DAY_END - STEP));
  return { start: fromMin(start), end: fromMin(Math.max(start + STEP, Math.min(endMin, DAY_END))) };
}

/** The next step mark after (`dir` 1) or before (-1) a minute; a minute off the marks lands on the nearest one that way. */
export const stepped = (minute: number, dir: 1 | -1) =>
  dir > 0 ? Math.floor(minute / STEP) * STEP + STEP : Math.ceil(minute / STEP) * STEP - STEP;

/** A start moved one step, the entry keeping its length (it stops at the day's edges). */
export function nudgedStart(start: string, end: string, dir: 1 | -1) {
  const length = Math.max(toMin(end) - toMin(start), STEP);
  const s = Math.max(0, Math.min(stepped(toMin(start), dir), DAY_END - length));
  return { start: fromMin(s), end: fromMin(Math.min(s + length, DAY_END)) };
}

/** An end moved one step: never before one step after the start, never past the day. */
export function nudgedEnd(start: string, end: string, dir: 1 | -1) {
  return fromMin(Math.max(toMin(start) + STEP, Math.min(stepped(toMin(end), dir), DAY_END)));
}
