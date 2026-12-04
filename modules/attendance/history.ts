// How Attendance's audit entries read in History (lib/history.ts), contributed through its
// registry entry: the Roll calls (their start, save, later changes and delete, and their student
// rows once saved), the Roll call lists (changes to the titles and marks, and the Mark links) and
// Attendance's settings (the Rate band levels).
import { check } from "@/lib/action";
import {
  fieldReader,
  joinSummary,
  lookupOr,
  mentionedIds,
  unknownTable,
  type HistoryDescriber,
  type HistoryEntry,
  type HistoryFields,
  type Lookup,
} from "@/lib/history";
import type { I18n } from "@/lib/i18n/core";
import { board } from "@/modules/schedules";
import { formatPercent } from "./rate";

type Table =
  | "roll_calls"
  | "roll_call_students"
  | "roll_call_titles"
  | "roll_call_marks"
  | "roll_call_mark_locations"
  | "attendance_settings";

/** The names Attendance's entries mention: Roll calls (title and start time), titles, marks and Locations. */
type Names = { rollCall: Lookup; rollCallTitle: Lookup; rollCallMark: Lookup; linkedLocation: Lookup };

const percent = (v: unknown, { t }: I18n) => formatPercent(t, Number(v));

const fields = {
  // Roll calls.
  title_id: { label: "attendance.history.fields.title_id", none: "attendance.untitled", read: (v, _, names) => names.rollCallTitle(Number(v)) },
  status: { label: "attendance.history.fields.status", read: (v, { t }) => t(v === "saved" ? "attendance.history.saved" : "attendance.history.open") },
  started_at: { label: "attendance.history.fields.started_at", read: (v, { f }) => f.dateTime(String(v)) },
  saved_at: { label: "attendance.history.fields.saved_at", read: (v, { f }) => f.dateTime(String(v)) },
  // Their student rows. No mark is unmarked, a state of its own.
  roll_call_id: { label: "attendance.history.fields.roll_call_id", read: (v, _, names) => names.rollCall(Number(v)) },
  mark_id: { label: "attendance.history.fields.mark_id", none: "attendance.history.unmarked", read: (v, _, names) => names.rollCallMark(Number(v)) },
  note: { label: "attendance.history.fields.note" },
  // Only a Prefilled mark (ADR 0009) carries it: no key reads as no.
  mark_prefilled: { label: "attendance.history.fields.mark_prefilled", none: "attendance.history.no", read: (_, { t }) => t("attendance.history.yes") },
  // The Mark links.
  location_id: { label: "attendance.history.fields.location_id", read: (v, _, names) => names.linkedLocation(Number(v)) },
  // The lists.
  name: { label: "attendance.history.fields.name" },
  color: { label: "attendance.history.fields.color" },
  code: { label: "attendance.history.fields.code" },
  position: { label: "attendance.history.fields.position" },
  // A mark's Mark weight; none is Not counted, which is not 0%.
  weight: {
    label: "attendance.history.fields.weight",
    none: "attendance.history.notCounted",
    read: percent,
  },
  // The Rate band levels.
  yellow_from: { label: "attendance.history.fields.yellow_from", read: percent },
  green_from: { label: "attendance.history.fields.green_from", read: percent },
  // Not retired is a state of its own, not a missing value.
  retired_at: { label: "attendance.history.fields.retired_at", none: "attendance.history.no", read: (v, { f }) => f.dateTime(String(v)) },
} satisfies HistoryFields<Names>;

/** The mark ids a saved entry's counts (`{ "<mark id>": n }`) mention. */
function countedMarks(entries: readonly HistoryEntry[]): number[] {
  return entries.flatMap(({ after }) => Object.keys((after?.counts as Record<string, number> | undefined) ?? {}).map(Number));
}

/** "Present: 12, Absent: 1, unmarked: 2", from a saved entry. */
function countsLine({ t }: I18n, data: Record<string, unknown>, names: Names): string | null {
  if (!data.counts) return null;
  const counts = Object.entries(data.counts as Record<string, number>).map(([mark, n]) => `${names.rollCallMark(Number(mark))}: ${n}`);
  return [...counts, `${t("attendance.history.unmarked")}: ${Number(data.unmarked ?? 0)}`].join(", ");
}

/**
 * Roll calls are logged under `roll_calls` (their own fields; a save also carries `counts`,
 * `unmarked` and `total` at save) and their student rows under `roll_call_students` (`roll_call_id`,
 * `student_id`, `mark_id`, `note`, and `mark_prefilled` for a Prefilled mark). Titles, marks and
 * Mark links are logged under their own tables, the whole row each time, and so is Attendance's
 * settings row (`attendance_settings`, row id 1).
 */
export const history: HistoryDescriber<Table, Names> = {
  kinds: {
    rollCalls: { label: "attendance.history.kinds.rollCalls", tables: ["roll_calls", "roll_call_students"], student: true },
    rollCallLists: { label: "attendance.history.kinds.rollCallLists", tables: ["roll_call_titles", "roll_call_marks", "roll_call_mark_locations"] },
    attendanceSettings: { label: "attendance.history.kinds.attendanceSettings", tables: ["attendance_settings"] },
  },
  fields,

  /** The Roll calls, titles and marks the entries mention, by name; a deleted one by its fallback. */
  async names(supabase, entries, i18n) {
    const { f } = i18n;
    const { data: calls } = check(
      await supabase.from("roll_calls").select("id, title_id, started_at").in("id", mentionedIds(entries, ["roll_call_id"])),
    );
    const titleIds = [...new Set([...mentionedIds(entries, ["title_id"]), ...calls.map((c) => c.title_id).filter((id): id is number => id !== null)])];
    const [{ data: titles }, { data: marks }, locations] = await Promise.all([
      supabase.from("roll_call_titles").select("id, name").in("id", titleIds).then(check),
      supabase.from("roll_call_marks").select("id, name").in("id", [...new Set([...mentionedIds(entries, ["mark_id"]), ...countedMarks(entries)])]).then(check),
      // Locations are Schedules': read through its board read (ADR 0003), only when an entry mentions one.
      mentionedIds(entries, ["location_id"]).length > 0 ? board.locations(supabase) : Promise.resolve([]),
    ]);
    const title = lookupOr(new Map(titles.map((x) => [x.id, x])), i18n);
    const rollCalls = new Map(
      calls.map((c) => [c.id, { name: `${c.title_id === null ? i18n.t("attendance.untitled") : title(c.title_id)} · ${f.dateTime(c.started_at)}` }]),
    );
    return {
      rollCall: lookupOr(rollCalls, i18n),
      rollCallTitle: title,
      rollCallMark: lookupOr(new Map(marks.map((x) => [x.id, x])), i18n),
      linkedLocation: lookupOr(new Map(locations.map((x) => [x.id, x])), i18n),
    };
  },

  subject(table, data) {
    switch (table) {
      case "roll_call_students":
        return { type: "student", id: Number(data.student_id) };
      case "roll_calls":
      case "roll_call_titles":
      case "roll_call_marks":
      case "roll_call_mark_locations":
      case "attendance_settings":
        return null;
      default:
        return unknownTable(table);
    }
  },

  summary(table, data, i18n, names) {
    const { t } = i18n;
    const value = fieldReader(fields, i18n, names);
    switch (table) {
      case "roll_calls":
        return joinSummary([value("title_id", data.title_id), value("started_at", data.started_at), value("status", data.status), countsLine(i18n, data, names)]);
      case "roll_call_students":
        return joinSummary([value("roll_call_id", data.roll_call_id), names.student(Number(data.student_id)), value("mark_id", data.mark_id), data.note]);
      case "roll_call_titles":
      case "roll_call_marks":
        return joinSummary([String(data.name), data.retired_at != null && t("attendance.history.retired")]);
      case "roll_call_mark_locations":
        return joinSummary([value("mark_id", data.mark_id), value("location_id", data.location_id)]);
      case "attendance_settings":
        return joinSummary([
          `${t("attendance.history.fields.yellow_from")}: ${value("yellow_from", data.yellow_from)}`,
          `${t("attendance.history.fields.green_from")}: ${value("green_from", data.green_from)}`,
        ]);
      default:
        return unknownTable(table);
    }
  },

  tableLabel({ t }, table) {
    return t(`attendance.history.tables.${table}`);
  },
};
