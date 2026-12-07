// Time helpers. Schedules are stored in facility-local wall time; exceptions are stored as
// absolute instants (timestamptz). The facility is in Germany, so local time is always Berlin time.

/** The facility's time zone. The database functions use the same one. */
export const FACILITY_TIME_ZONE = "Europe/Berlin";

/** Weekday numbers as stored in plans: 1 = Monday … 7 = Sunday. */
export const WEEKDAY_NUMBERS = [1, 2, 3, 4, 5, 6, 7] as const;

/** "08:00:00" -> "08:00" */
export function hhmm(time: string) {
  return time.slice(0, 5);
}

function parts(date: Date) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: FACILITY_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

/** Offset of facility-local time from UTC at instant `date`, in milliseconds. */
function offsetMs(date: Date) {
  const p = parts(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Facility-local "YYYY-MM-DDTHH:mm" (datetime-local value) -> absolute Date. */
export function localToDate(local: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) throw new Error(`Invalid local date-time: ${local}`);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Two passes handle DST transitions correctly.
  let result = guess - offsetMs(new Date(guess));
  result = guess - offsetMs(new Date(result));
  return new Date(result);
}

/** Absolute Date -> facility-local "YYYY-MM-DDTHH:mm". */
export function dateToLocal(date: Date): string {
  const p = parts(date);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Facility-local date/time parts of an instant (exported for the locale formatters). */
export function zonedParts(iso: string | Date) {
  return parts(new Date(iso));
}

/** Facility-local calendar day of an instant, as "YYYY-MM-DD". */
export function localDayKey(iso: string | Date) {
  const p = parts(new Date(iso));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function weekdayOfParts(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() || 7;
}

/** Shifts a "YYYY-MM-DD" calendar day by `deltaDays` calendar days. */
export function shiftDayKey(day: string, deltaDays: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

/** The day after a "YYYY-MM-DD" day, in the same shape. */
export function nextDayKey(day: string): string {
  return shiftDayKey(day, 1);
}

/** Whether `value` is a real calendar day as "YYYY-MM-DD" (the shape of `localDayKey`). */
export function isDayKey(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Weekday number (1 = Monday … 7 = Sunday) of a "YYYY-MM-DD" calendar day. */
export function dayWeekday(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return weekdayOfParts(y, m, d);
}

/** Facility-local weekday of an instant, numbered as in plans (1 = Monday … 7 = Sunday). */
export function localWeekday(iso: string | Date) {
  const p = parts(new Date(iso));
  return weekdayOfParts(p.year, p.month, p.day);
}

// ── Locale-driven patterns ────────────────────────────────────
// Output is built from parts rather than Intl's date formats so it is identical on the server
// and in every browser (no hydration mismatches, no locale-data quirks), and so the same
// pattern can be parsed back from what users type.

/** Formats y/m/d with a pattern of DD|D, MM|M and YYYY, e.g. "DD.MM.YYYY" or "M/D/YYYY". */
export function formatDatePattern(y: number, m: number, d: number, pattern: string) {
  return pattern.replace(/YYYY|DD?|MM?/g, (t) =>
    t === "YYYY" ? String(y) : t === "DD" ? pad2(d) : t === "D" ? String(d) : t === "MM" ? pad2(m) : String(m),
  );
}

/** Parses a date typed in `pattern`'s field order (single-digit day/month allowed) -> "YYYY-MM-DD". */
export function parseDatePattern(text: string, pattern: string): string | null {
  const order = pattern.match(/YYYY|DD?|MM?/g) ?? [];
  const nums = text.trim().split(/[^\d]+/).filter(Boolean);
  if (order.length !== 3 || nums.length !== 3) return null;
  const val = (tok: string) => Number(nums[order.findIndex((t) => t[0] === tok)]);
  const yearText = nums[order.findIndex((t) => t[0] === "Y")];
  if (yearText.length !== 4) return null;
  const [y, mo, d] = [val("Y"), val("M"), val("D")];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

export function is12h(timeFormat: string) {
  return timeFormat.includes("a");
}

/** "HH:mm" (24h wall time) -> display in `timeFormat` ("HH:mm", "H:mm", "hh:mm a", "h:mm a"). */
export function formatClock(time: string, timeFormat: string, dayPeriods: [string, string]) {
  const [h, m] = [Number(time.slice(0, 2)), time.slice(3, 5)];
  if (!is12h(timeFormat)) return `${timeFormat.startsWith("HH") ? pad2(h) : h}:${m}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${timeFormat.startsWith("hh") ? pad2(h12) : h12}:${m} ${dayPeriods[h < 12 ? 0 : 1]}`;
}

/**
 * Lenient time input -> "HH:mm". Accepts 24h ("8:30", "0830", "14:00") and, with a day period,
 * 12h ("8:30 pm", "8pm"). `dayPeriods` are the locale's AM/PM labels; "am"/"pm" always work.
 */
export function parseClock(text: string, dayPeriods: [string, string]): string | null {
  const norm = (s: string) => s.toLocaleLowerCase().replace(/[\s.]/g, "");
  let t = norm(text);
  let period: 0 | 1 | null = null;
  for (const [i, labels] of [[0, [dayPeriods[0], "am", "a"]], [1, [dayPeriods[1], "pm", "p"]]] as const) {
    const hit = labels.map(norm).find((l) => l && t.endsWith(l));
    if (hit) {
      period = i;
      t = t.slice(0, -hit.length);
      break;
    }
  }
  const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(t);
  if (!m || (m[2] === undefined && period === null)) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (period !== null) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (period === 1 ? 12 : 0);
  }
  if (h > 23) return null;
  return `${pad2(h)}:${pad2(min)}`;
}

/** Canonical 24h "HH:mm" (as submitted by the time inputs) -> itself, or null if invalid. */
export function normalizeTime(text: string): string | null {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [h, min] = [+m[1], +m[2]];
  if (h > 23 || min > 59) return null;
  return `${pad2(h)}:${pad2(min)}`;
}
