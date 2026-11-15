// Time helpers. Schedules are stored in facility-local wall time (app_settings.timezone);
// exceptions are stored as absolute instants (timestamptz).

export const WEEKDAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 7, short: "Sun", long: "Sunday" },
] as const;

export function weekdayShort(n: number) {
  return WEEKDAYS.find((d) => d.value === n)?.short ?? "?";
}

/** "08:00:00" -> "08:00" */
export function hhmm(time: string) {
  return time.slice(0, 5);
}

function parts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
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

/** Offset of `timeZone` from UTC at instant `date`, in milliseconds. */
function offsetMs(date: Date, timeZone: string) {
  const p = parts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Facility-local "YYYY-MM-DDTHH:mm" (datetime-local value) -> absolute Date. */
export function localToDate(local: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) throw new Error(`Invalid local date-time: ${local}`);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Two passes handle DST transitions correctly.
  let result = guess - offsetMs(new Date(guess), timeZone);
  result = guess - offsetMs(new Date(result), timeZone);
  return new Date(result);
}

/** Absolute Date -> facility-local "YYYY-MM-DDTHH:mm". */
export function dateToLocal(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

// App-wide display format: dates as DD.MM.YYYY, times as 24h HH:mm.
// Built from parts so the output doesn't depend on locale data quirks.

/** Absolute instant -> facility-local "HH:mm". */
export function formatTime(iso: string | Date, timeZone: string) {
  const p = parts(new Date(iso), timeZone);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** Absolute instant -> facility-local "DD.MM.YYYY". */
export function formatDate(iso: string | Date, timeZone: string) {
  const p = parts(new Date(iso), timeZone);
  return `${pad2(p.day)}.${pad2(p.month)}.${p.year}`;
}

/** Absolute instant -> facility-local "DD.MM.YYYY HH:mm". */
export function formatDateTime(iso: string | Date, timeZone: string) {
  return `${formatDate(iso, timeZone)} ${formatTime(iso, timeZone)}`;
}

/** "YYYY-MM-DD" -> "DD.MM.YYYY" (returns "" for anything else). */
export function isoDateToDisplay(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

/** "DD.MM.YYYY" (also "D.M.YYYY") -> "YYYY-MM-DD", or null if not a real date. */
export function displayToIsoDate(text: string): string | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [+m[1], +m[2], +m[3]];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

/** Lenient 24h time ("8:30", "08:30", "830", "0830") -> "HH:mm", or null if invalid. */
export function normalizeTime(text: string): string | null {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [h, min] = [+m[1], +m[2]];
  if (h > 23 || min > 59) return null;
  return `${pad2(h)}:${pad2(min)}`;
}
