// Core, client-safe Duty plan types, validation, and lightweight formatting shared by server DAL,
// Server Actions, Server Components, and the Duties workspace projection module.
import { UserError, idArg } from "@/lib/action";
import { dateToLocal, isDayKey, localToDate } from "@/lib/time";
import { sortByDutyOrder, type DutyOrderKey } from "./duty-order";
import type { DutyType } from "./duty-types-validation";

export const DUTY_PLAN_TITLE_MAX = 120;

export type DutyPlanStatus = "draft" | "planned" | "active" | "archived";

export type DutyPlanMeta = {
  id: number;
  publicId: string;
  status: DutyPlanStatus;
  title: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
  publishedByName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DutyPlanStudent = {
  id: number;
  firstName: string;
  lastName: string;
  isActive: boolean;
  groupIds: readonly number[];
};

export type DutyAssignment = {
  dutyTypeId: number;
  studentId: number;
};

export type PublishedRound = {
  roundNumber: number;
  plan: DutyPlanMeta;
  assignments: readonly DutyAssignment[];
};

export type DraftRoundColumn = {
  plan: DutyPlanMeta;
  assignments: readonly DutyAssignment[];
};

export type ChangedStudent = {
  studentId: number;
  dutyTypeIds: readonly number[];
  dutyNames: readonly string[];
  previousDutyTypeIds: readonly number[];
  previousDutyNames: readonly string[];
};

type RawChangedStudent = {
  student_id?: unknown;
  duty_type_ids?: unknown;
  duty_names?: unknown;
  previous_duty_type_ids?: unknown;
  previous_duty_names?: unknown;
};

const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.map(Number) : []);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/**
 * Maps the `changed_students` array a Duty plan write function returns (built by the SQL helpers
 * `duty_plan_student_changes` / `duty_changes_for_active_students`) to `ChangedStudent` rows, ready
 * for `notifyAffectedDutyStudents`. Extra keys (added/removed Duty types) are ignored.
 */
export function parseChangedStudents(raw: unknown): ChangedStudent[] {
  if (!Array.isArray(raw)) return [];
  return (raw as RawChangedStudent[]).map((row) => ({
    studentId: Number(row.student_id),
    dutyTypeIds: numbers(row.duty_type_ids),
    dutyNames: strings(row.duty_names),
    previousDutyTypeIds: numbers(row.previous_duty_type_ids),
    previousDutyNames: strings(row.previous_duty_names),
  }));
}

/**
 * The part of a plan's assignments that may be copied into a new plan (a draft or a past round):
 * only assignments of active Students (among `students`) to active Duty types (among `dutyTypes`).
 */
export function assignableCopy(
  assignments: readonly DutyAssignment[],
  students: readonly Pick<DutyPlanStudent, "id" | "isActive">[],
  dutyTypes: readonly Pick<DutyType, "id" | "retiredAt">[],
): DutyAssignment[] {
  const activeStudents = new Set(students.filter((s) => s.isActive).map((s) => s.id));
  const activeTypes = new Set(dutyTypes.filter((d) => d.retiredAt === null).map((d) => d.id));
  return assignments
    .filter((a) => activeStudents.has(a.studentId) && activeTypes.has(a.dutyTypeId))
    .map(({ studentId, dutyTypeId }) => ({ studentId, dutyTypeId }));
}

/**
 * What the plan editor (recording a past round, editing a published plan) saves: the optional
 * title, the facility-local publish day ("YYYY-MM-DD") and time ("HH:mm"), and the full
 * assignment set.
 */
export type PlanEditorValues = {
  /** As typed; blank means untitled. */
  title: string;
  day: string;
  time: string;
  assignments: DutyAssignment[];
};

/** "HH:mm", 00:00 to 23:59. */
const isClockTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/**
 * The plan editor's values as a Server Action receives them (untrusted): the title as typed (blank
 * means untitled), the facility-local day (`YYYY-MM-DD`) and time (`HH:mm`), each null when missing
 * or malformed, and the assignments. Values of the wrong shape, including a title that isn't a
 * string, throw `errors.invalidSelection`.
 */
export function parsePlanEditorValues(values: unknown): {
  title: string;
  day: string | null;
  time: string | null;
  assignments: DutyAssignment[];
} {
  const v = (values ?? {}) as Partial<Record<keyof PlanEditorValues, unknown>>;
  if (typeof values !== "object" || typeof v.title !== "string" || !Array.isArray(v.assignments)) {
    throw new UserError("errors.invalidSelection");
  }
  return {
    title: v.title,
    day: typeof v.day === "string" && isDayKey(v.day) ? v.day : null,
    time: typeof v.time === "string" && isClockTime(v.time) ? v.time : null,
    assignments: v.assignments.map((a: { studentId?: unknown; dutyTypeId?: unknown } | null) => ({
      studentId: idArg(a?.studentId),
      dutyTypeId: idArg(a?.dutyTypeId),
    })),
  };
}

/** Default time of day for a past round's publish time, in facility time. */
export const PAST_ROUND_DEFAULT_TIME = "12:00";

/**
 * A past round's publish time as an ISO instant, from a facility-local (`Europe/Berlin`) calendar
 * day (`YYYY-MM-DD`) and time of day (`HH:mm`, default 12:00).
 */
export function pastRoundPublishedAt(day: string, time: string = PAST_ROUND_DEFAULT_TIME): string {
  return localToDate(`${day}T${time}`).toISOString();
}

/** `students` plus any of `more` it lacks (by id), e.g. inactive Students only a Planned round names. */
export function withStudents(
  students: readonly DutyPlanStudent[],
  more: readonly DutyPlanStudent[],
): readonly DutyPlanStudent[] {
  const known = new Set(students.map((s) => s.id));
  const missing = more.filter((s) => !known.has(s.id));
  return missing.length === 0 ? students : [...students, ...missing];
}

/**
 * The publish time a Planned round gets when staff pick a Cycle (ADR 0018): facility-local midnight
 * at the start of the Cycle's first day. Filled in once; the round keeps no link to the Cycle.
 */
export function plannedRoundPublishAtForCycle(cycle: { firstDay: string }): string {
  return pastRoundPublishedAt(cycle.firstDay, "00:00");
}

/** A stored publish time as the plan editor shows it: facility-local day and time of day. */
export function planEditorDayTime(publishedAt: string): { day: string; time: string } {
  const [day, time] = dateToLocal(new Date(publishedAt)).split("T");
  return { day, time };
}

/**
 * The publish time an edit saves: the stored `original` instant (seconds and all) while the
 * editor's facility-local day and time still match it, else the new day and time.
 */
export function editedPublishedAt(original: string, day: string, time: string): string {
  const shown = planEditorDayTime(original);
  return shown.day === day && shown.time === time ? original : pastRoundPublishedAt(day, time);
}

/** One version of a published Duty plan, as the plan editor compares them. */
export type PlanVersion = {
  title: string | null;
  publishedAt: string | null;
  assignments: readonly DutyAssignment[];
};

/** One Student's change between two plan versions; both lists in canonical Duty order. */
export type PlanStudentChange = {
  studentId: number;
  addedDutyTypeIds: number[];
  removedDutyTypeIds: number[];
};

/** Everything an edit changes, as the confirmation popup lists it. */
export type PlanChange = {
  /** Students whose Duty types changed, in the order of the `students` given (others last, by id). */
  students: PlanStudentChange[];
  title: { before: string | null; after: string | null } | null;
  publishedAt: { before: string | null; after: string | null } | null;
  /** Editing the active plan only: the changed Students who are active, i.e. who get a Notification. */
  notifiedStudentIds: number[];
  unchanged: boolean;
};

const normalTitle = (title: string | null): string | null => title?.replace(/\r\n?/g, "\n").trim() || null;

const sameInstant = (a: string | null, b: string | null): boolean =>
  a === b || (a !== null && b !== null && Date.parse(a) === Date.parse(b));

function dutyTypeIdsByStudent(assignments: readonly DutyAssignment[]): Map<number, Set<number>> {
  const map = new Map<number, Set<number>>();
  for (const a of assignments) {
    const set = map.get(a.studentId);
    if (set) set.add(a.dutyTypeId);
    else map.set(a.studentId, new Set([a.dutyTypeId]));
  }
  return map;
}

/**
 * What saving `after` over `before` changes (ADR 0014): per Student the Duty types added and removed
 * (canonical Duty order by `dutyTypes`; ids not among them last), the title and publish time when
 * they change (a title is compared trimmed, a publish time as an instant), and for the active plan
 * (`isActivePlan`) the active Students who would be notified, the same rule as publishing.
 * `unchanged` decides whether Save is offered at all.
 */
export function diffPlanVersions(
  before: PlanVersion,
  after: PlanVersion,
  context: {
    isActivePlan: boolean;
    dutyTypes: readonly DutyOrderKey[];
    students: readonly Pick<DutyPlanStudent, "id" | "isActive">[];
  },
): PlanChange {
  const typeOrder = new Map(sortByDutyOrder(context.dutyTypes).map((d, idx) => [d.id, idx]));
  const byDutyOrder = (a: number, b: number) =>
    (typeOrder.get(a) ?? Infinity) - (typeOrder.get(b) ?? Infinity) || a - b;
  const studentOrder = new Map(context.students.map((s, idx) => [s.id, idx]));
  const activeStudents = new Set(context.students.filter((s) => s.isActive).map((s) => s.id));

  const beforeSets = dutyTypeIdsByStudent(before.assignments);
  const afterSets = dutyTypeIdsByStudent(after.assignments);
  const studentIds = [...new Set([...beforeSets.keys(), ...afterSets.keys()])].sort(
    (a, b) => (studentOrder.get(a) ?? Infinity) - (studentOrder.get(b) ?? Infinity) || a - b,
  );

  const students: PlanStudentChange[] = [];
  for (const studentId of studentIds) {
    const was = beforeSets.get(studentId) ?? new Set<number>();
    const now = afterSets.get(studentId) ?? new Set<number>();
    const addedDutyTypeIds = [...now].filter((id) => !was.has(id)).sort(byDutyOrder);
    const removedDutyTypeIds = [...was].filter((id) => !now.has(id)).sort(byDutyOrder);
    if (addedDutyTypeIds.length > 0 || removedDutyTypeIds.length > 0) {
      students.push({ studentId, addedDutyTypeIds, removedDutyTypeIds });
    }
  }

  const titleBefore = normalTitle(before.title);
  const titleAfter = normalTitle(after.title);
  const title = titleBefore === titleAfter ? null : { before: titleBefore, after: titleAfter };
  const publishedAt = sameInstant(before.publishedAt, after.publishedAt)
    ? null
    : { before: before.publishedAt, after: after.publishedAt };

  return {
    students,
    title,
    publishedAt,
    notifiedStudentIds: context.isActivePlan
      ? students.map((s) => s.studentId).filter((id) => activeStudents.has(id))
      : [],
    unchanged: students.length === 0 && title === null && publishedAt === null,
  };
}

export type PublishDutyPlanResult = {
  planId: number;
  archivedPlanId: number | null;
  changedStudents: readonly ChangedStudent[];
};

export type ArchivedDutyPlanSummary = {
  plan: DutyPlanMeta;
  roundNumber: number;
  coveredDutyTypeCount: number;
  assignedStudentCount: number;
  assignedActiveStudentCount: number;
};

export type FairnessWindow = "last10" | "last20" | "all";

export const DEFAULT_FAIRNESS_WINDOW: FairnessWindow = "last10";

export function isFairnessWindow(value: unknown): value is FairnessWindow {
  return value === "last10" || value === "last20" || value === "all";
}

/**
 * Normalises and validates an optional Duty plan title (up to 120 trimmed characters; empty
 * or whitespace-only becomes null).
 */
export function validatePlanTitle(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.replace(/\r\n?/g, "\n").trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > DUTY_PLAN_TITLE_MAX) {
    throw new UserError("duties.errors.planTitleTooLong", { max: DUTY_PLAN_TITLE_MAX });
  }
  return trimmed;
}

/**
 * Formats a published round's display title: `<title> (#N)` when titled, `#N · <publish date>`
 * when untitled, or `#N` if neither is present.
 */
export function formatRoundTitle(
  plan: Pick<DutyPlanMeta, "title" | "publishedAt">,
  roundNumber: number,
  formatDate: (iso: string) => string,
  formatNumber: (n: number) => string = String,
): string {
  const num = `#${formatNumber(roundNumber)}`;
  const trimmed = plan.title?.trim() ?? "";
  if (trimmed.length > 0) {
    return `${trimmed} (${num})`;
  }
  if (plan.publishedAt) {
    return `${num} · ${formatDate(plan.publishedAt)}`;
  }
  return num;
}

/** Where a publish lands: the Duties page, told how many Students were notified. */
export function publishedHref(notifiedCount: number): string {
  return `/duties?published=${notifiedCount}`;
}

/** How many Students the publish that led to `/duties` notified (its `?published=`), or null. */
export function publishedNotifiedCount(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : null;
}

/**
 * The most recent published plan, offered as the start of a new one: the active plan, or with
 * none active the newest archived one. `rounds` are in publish order, as `publishedRounds` reads them.
 */
export function latestRound<R extends Pick<PublishedRound, "plan">>(rounds: readonly R[]): R | null {
  return rounds.find((r) => r.plan.status === "active") ?? rounds.at(-1) ?? null;
}

/** The most recent published plan (the active one, else the newest archived), offered as a new plan's start. */
export type LatestPlan = { id: number; label: string };

/** `latest` (see `latestRound`) as the Start new plan menu offers it: by id and round title. */
export function latestPlanOption(
  latest: Pick<PublishedRound, "plan" | "roundNumber"> | null,
  formatDate: (iso: string) => string,
  formatNumber: (n: number) => string = String,
): LatestPlan | null {
  return latest
    ? { id: latest.plan.id, label: formatRoundTitle(latest.plan, latest.roundNumber, formatDate, formatNumber) }
    : null;
}

/**
 * Where a plan opens, under the menu entry it belongs to: the active plan on the Duties page, an
 * archived plan in the Archive, a Scheduled plan beside the Draft (ADR 0018) and the draft itself.
 */
export function planHref(plan: Pick<DutyPlanMeta, "status" | "publicId">): string {
  switch (plan.status) {
    case "active":
      return "/duties";
    case "archived":
      return `/duties/archive/${plan.publicId}`;
    case "planned":
      return `/duties/draft/${plan.publicId}`;
    case "draft":
      return "/duties/draft";
  }
}
