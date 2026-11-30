// Standing Duty plans & assignments DAL (Spec #134, Ticket #136).
//
// Every function takes the caller's Supabase client and relies on RLS + database RPCs: Staff
// (is_staff()) read all plans and mutate only the singleton open draft; anon, pending, and Student
// accounts have zero direct access to duty_plans / duty_assignments.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { dutyTypes } from "./duty-types";
import {
  DEFAULT_FAIRNESS_WINDOW,
  planFairDraftAssignments,
  type FairnessWindow,
} from "./fairness-model";
import { notifyAffectedDutyStudents } from "./notifications";
import {
  DUTY_PLAN_TITLE_MAX,
  summarizeArchivedPlan,
  validatePlanTitle,
  type ArchivedDutyPlanSummary,
  type ChangedStudent,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStatus,
  type DutyPlanStudent,
  type PublishDutyPlanResult,
} from "./plans-model";
import type { PublishedRound } from "./spreadsheet-model";

export {
  DUTY_PLAN_TITLE_MAX,
  validatePlanTitle,
  type ArchivedDutyPlanSummary,
  type ChangedStudent,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStatus,
  type DutyPlanStudent,
  type PublishDutyPlanResult,
  type PublishedRound,
};

export type DutyPlanDetail = {
  plan: DutyPlanMeta;
  assignments: DutyAssignment[];
};

export type PublishedRoundsData = {
  rounds: PublishedRound[];
  students: DutyPlanStudent[];
};

const DEFAULT_PAGE_SIZE = 1000;
const ID_CHUNK_SIZE = 100;

function normalizePageSize(pageSize?: number): number {
  if (pageSize == null || !Number.isFinite(pageSize)) return DEFAULT_PAGE_SIZE;
  return Math.max(1, Math.min(DEFAULT_PAGE_SIZE, Math.floor(pageSize)));
}

async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: Parameters<typeof check>[0]["error"] }>,
  pageSize: number,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data } = check(await fetchPage(from, from + pageSize - 1));
    out.push(...data);
    if (data.length < pageSize) break;
  }
  return out;
}

function chunkIds(ids: readonly number[], size = ID_CHUNK_SIZE): number[][] {
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

type PlanRow = {
  id: number;
  status: DutyPlanStatus;
  title: string | null;
  published_at: string | null;
  published_by: string | null;
  created_at: string;
  updated_at: string;
  publisher: { full_name: string | null } | null;
};

function mapPlan(row: PlanRow): DutyPlanMeta {
  return {
    id: row.id,
    status: row.status,
    title: row.title,
    publishedAt: row.published_at,
    publishedBy: row.published_by,
    publishedByName: row.publisher?.full_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const PLAN_SELECT =
  "id, status, title, published_at, published_by, created_at, updated_at, publisher:profiles!duty_plans_published_by_fkey(full_name)";

async function planByStatus(supabase: Supabase, status: "active" | "draft"): Promise<DutyPlanDetail | null> {
  const { data: planRow } = check(
    await supabase
      .from("duty_plans")
      .select(PLAN_SELECT)
      .eq("status", status)
      .maybeSingle(),
  );
  if (!planRow) return null;

  const { data: rows } = check(
    await supabase
      .from("duty_assignments")
      .select("duty_type_id, student_id")
      .eq("duty_plan_id", planRow.id),
  );

  return {
    plan: mapPlan(planRow as PlanRow),
    assignments: rows.map((r) => ({ dutyTypeId: r.duty_type_id, studentId: r.student_id })),
  };
}

/** The current active Duty plan and its assignments, or null if none has been published yet. */
export async function activePlan(supabase: Supabase): Promise<DutyPlanDetail | null> {
  return planByStatus(supabase, "active");
}

/** The shared open draft Duty plan and its assignments, or null when no draft is open. */
export async function draftPlan(supabase: Supabase): Promise<DutyPlanDetail | null> {
  return planByStatus(supabase, "draft");
}

/** All archived Duty plans newest first (`published_at desc, id desc`) with assignment summaries. */
export async function archivedPlans(supabase: Supabase): Promise<ArchivedDutyPlanSummary[]> {
  const { data: planRows } = check(
    await supabase
      .from("duty_plans")
      .select(PLAN_SELECT)
      .eq("status", "archived")
      .order("published_at", { ascending: false })
      .order("id", { ascending: false }),
  );
  if (planRows.length === 0) return [];

  const planIds = planRows.map((p) => p.id);
  const { data: assignmentRows } = check(
    await supabase
      .from("duty_assignments")
      .select("duty_plan_id, duty_type_id, student_id")
      .in("duty_plan_id", planIds),
  );

  const allStudentIds = [...new Set(assignmentRows.map((r) => r.student_id))];
  const activeStudentIds = new Set<number>();
  if (allStudentIds.length > 0) {
    const { data: studentRows } = check(
      await supabase.from("students").select("id").in("id", allStudentIds).eq("is_active", true),
    );
    for (const s of studentRows) activeStudentIds.add(s.id);
  }

  const byPlan = new Map<number, DutyAssignment[]>();
  for (const row of assignmentRows) {
    let list = byPlan.get(row.duty_plan_id);
    if (!list) {
      list = [];
      byPlan.set(row.duty_plan_id, list);
    }
    list.push({ dutyTypeId: row.duty_type_id, studentId: row.student_id });
  }

  return planRows.map((row) =>
    summarizeArchivedPlan(mapPlan(row as PlanRow), byPlan.get(row.id) ?? [], activeStudentIds),
  );
}

/** One archived Duty plan and its assignments, or null if missing, draft, or active. */
export async function archivedPlan(supabase: Supabase, id: number): Promise<DutyPlanDetail | null> {
  const { data: planRow } = check(
    await supabase
      .from("duty_plans")
      .select(PLAN_SELECT)
      .eq("id", idArg(id))
      .eq("status", "archived")
      .maybeSingle(),
  );
  if (!planRow) return null;

  const { data: rows } = check(
    await supabase
      .from("duty_assignments")
      .select("duty_type_id, student_id")
      .eq("duty_plan_id", planRow.id),
  );

  return {
    plan: mapPlan(planRow as PlanRow),
    assignments: rows.map((r) => ({ dutyTypeId: r.duty_type_id, studentId: r.student_id })),
  };
}

type StudentRow = { id: number; first_name: string; last_name: string; is_active: boolean };
type MembershipRow = { student_id: number; group_id: number };

/**
 * Maps Student rows to `DutyPlanStudent`s. `groupIds` holds both Group and Club ids: Clubs are
 * `groups` rows of kind `club` and share `group_members` (ADR 0001).
 */
function toPlanStudents(
  students: readonly StudentRow[],
  memberships: readonly MembershipRow[],
): DutyPlanStudent[] {
  const groupsByStudent = new Map<number, number[]>();
  for (const m of memberships) {
    const list = groupsByStudent.get(m.student_id);
    if (list) list.push(m.group_id);
    else groupsByStudent.set(m.student_id, [m.group_id]);
  }
  return students.map((s) => ({
    id: s.id,
    firstName: s.first_name,
    lastName: s.last_name,
    isActive: s.is_active,
    groupIds: groupsByStudent.get(s.id) ?? [],
  }));
}

/** Loads specific Students (active or inactive) by id, with their Group and Club ids. */
export async function studentsByIds(
  supabase: Supabase,
  studentIds: readonly number[],
): Promise<DutyPlanStudent[]> {
  const uniqueIds = [...new Set(studentIds)];
  if (uniqueIds.length === 0) return [];

  const [{ data: studentRows }, { data: membershipRows }] = await Promise.all([
    supabase
      .from("students")
      .select("id, first_name, last_name, is_active")
      .in("id", uniqueIds)
      .then(check),
    supabase
      .from("group_members")
      .select("student_id, group_id")
      .in("student_id", uniqueIds)
      .then(check),
  ]);

  return toPlanStudents(studentRows, membershipRows);
}

/**
 * All active Students plus any inactive Students referenced by `extraStudentIds` (e.g. still
 * sitting on the active plan, open draft, or historical rounds), each with their Group and Club ids.
 */
export async function planStudents(
  supabase: Supabase,
  extraStudentIds: readonly number[] = [],
  options: { pageSize?: number } = {},
): Promise<DutyPlanStudent[]> {
  const pageSize = normalizePageSize(options.pageSize);
  const [activeRows, membershipRows] = await Promise.all([
    fetchAllPages<StudentRow>(
      (from, to) =>
        supabase
          .from("students")
          .select("id, first_name, last_name, is_active")
          .eq("is_active", true)
          .order("id", { ascending: true })
          .range(from, to),
      pageSize,
    ),
    fetchAllPages<MembershipRow>(
      (from, to) =>
        supabase
          .from("group_members")
          .select("student_id, group_id")
          .order("student_id", { ascending: true })
          .order("group_id", { ascending: true })
          .range(from, to),
      pageSize,
    ),
  ]);

  const seen = new Set(activeRows.map((s) => s.id));
  const missingIds = [...new Set(extraStudentIds)].filter((id) => !seen.has(id));

  const extraRows: StudentRow[] = [];
  for (const chunk of chunkIds(missingIds)) {
    const { data } = check(
      await supabase
        .from("students")
        .select("id, first_name, last_name, is_active")
        .in("id", chunk),
    );
    extraRows.push(...data);
  }

  return toPlanStudents([...activeRows, ...extraRows], membershipRows);
}

/**
 * Maps every published Duty plan id (`active` and `archived`) to its chronological 1-based round
 * number (`published_at asc, id asc`), paginated past PostgREST's 1,000-row cap.
 */
export async function publishedRoundNumbers(
  supabase: Supabase,
  options: { pageSize?: number } = {},
): Promise<Map<number, number>> {
  const pageSize = normalizePageSize(options.pageSize);
  const rows = await fetchAllPages<{ id: number }>(
    (from, to) =>
      supabase
        .from("duty_plans")
        .select("id")
        .in("status", ["active", "archived"])
        .order("published_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    pageSize,
  );
  return new Map(rows.map((row, idx) => [row.id, idx + 1]));
}

/**
 * Loads all published Duty plans (`active` and `archived`) in chronological order
 * (`published_at asc, id asc`) with sequential round numbers (`1..N`), all their assignments
 * (chunked & paginated past PostgREST's 1,000-row cap), and the required Students (all active
 * Students plus any inactive Students referenced by published rounds or `extraStudentIds`).
 */
export async function publishedRounds(
  supabase: Supabase,
  options: { extraStudentIds?: readonly number[]; pageSize?: number } = {},
): Promise<PublishedRoundsData> {
  const pageSize = normalizePageSize(options.pageSize);
  const planRows = await fetchAllPages<PlanRow>(
    (from, to) =>
      supabase
        .from("duty_plans")
        .select(PLAN_SELECT)
        .in("status", ["active", "archived"])
        .order("published_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    pageSize,
  );
  if (planRows.length === 0) {
    return { rounds: [], students: [] };
  }

  const planIds = planRows.map((p) => p.id);
  const byPlan = new Map<number, DutyAssignment[]>();
  const referencedStudentIds = new Set<number>(options.extraStudentIds ?? []);

  for (const chunk of chunkIds(planIds)) {
    const assignmentRows = await fetchAllPages<{
      id: number;
      duty_plan_id: number;
      duty_type_id: number;
      student_id: number;
    }>(
      (from, to) =>
        supabase
          .from("duty_assignments")
          .select("id, duty_plan_id, duty_type_id, student_id")
          .in("duty_plan_id", chunk)
          .order("id", { ascending: true })
          .range(from, to),
      pageSize,
    );

    for (const row of assignmentRows) {
      let list = byPlan.get(row.duty_plan_id);
      if (!list) {
        list = [];
        byPlan.set(row.duty_plan_id, list);
      }
      list.push({ dutyTypeId: row.duty_type_id, studentId: row.student_id });
      referencedStudentIds.add(row.student_id);
    }
  }

  const students = await planStudents(supabase, [...referencedStudentIds], { pageSize });
  const rounds: PublishedRound[] = planRows.map((row, idx) => ({
    roundNumber: idx + 1,
    plan: mapPlan(row),
    assignments: byPlan.get(row.id) ?? [],
  }));

  return { rounds, students };
}

/**
 * Starts a new shared draft Duty plan — empty or copied from an active/archived plan (omitting
 * inactive Students and retired Duty types). Rejects if a draft is already open.
 */
export async function createDutyPlanDraft(
  supabase: Supabase,
  options: { copyFromPlanId?: number | null; title?: string | null } = {},
): Promise<number> {
  const title = validatePlanTitle(options.title);
  const copyFrom = options.copyFromPlanId != null ? idArg(options.copyFromPlanId) : undefined;
  const { data, error } = await supabase.rpc("create_duty_plan_draft", {
    p_copy_from_plan_id: copyFrom,
    p_title: title ?? undefined,
  });
  throwFor(error, {
    "23505": "duties.errors.draftExists",
    "22023": "errors.invalidSelection",
    "23514": "duties.errors.planTitleTooLong",
  });
  return Number(data);
}

/** Updates the optional title on the open draft Duty plan. */
export async function updateDraftTitle(
  supabase: Supabase,
  draftId: number,
  rawTitle: string | null,
): Promise<void> {
  const title = validatePlanTitle(rawTitle);
  const { data, error } = await supabase
    .from("duty_plans")
    .update({ title })
    .eq("id", idArg(draftId))
    .eq("status", "draft")
    .select("id");
  throwFor(error, {
    "23514": "duties.errors.planTitleTooLong",
    "22023": "duties.errors.noDraft",
  });
  if (!data?.length) throw new UserError("duties.errors.noDraft");
}

/** Adds one active Student to one active Duty type on the open draft. */
export async function addDraftAssignment(
  supabase: Supabase,
  draftId: number,
  dutyTypeId: number,
  studentId: number,
): Promise<void> {
  const { error } = await supabase.from("duty_assignments").insert({
    duty_plan_id: idArg(draftId),
    duty_type_id: idArg(dutyTypeId),
    student_id: idArg(studentId),
  });
  throwFor(error, {
    "23505": "duties.errors.alreadyAssigned",
    "22023": "duties.errors.cannotAssign",
    "23503": "errors.invalidSelection",
  });
}

/** Removes one Student from one Duty type on the open draft (also removes now-inactive Students). */
export async function removeDraftAssignment(
  supabase: Supabase,
  draftId: number,
  dutyTypeId: number,
  studentId: number,
): Promise<void> {
  const { data, error } = await supabase
    .from("duty_assignments")
    .delete()
    .eq("duty_plan_id", idArg(draftId))
    .eq("duty_type_id", idArg(dutyTypeId))
    .eq("student_id", idArg(studentId))
    .select("duty_plan_id");
  throwFor(error, {
    "22023": "duties.errors.noDraft",
  });
  if (data?.length) return;
  // Nothing deleted: fine on an open draft (already removed), but the draft itself may be gone.
  const { data: draft } = check(
    await supabase.from("duty_plans").select("id").eq("id", draftId).eq("status", "draft").maybeSingle(),
  );
  if (!draft) throw new UserError("duties.errors.noDraft");
}

/**
 * Atomically replaces all draft Duty assignments for one Student in a single transaction.
 * Passing an empty list clears all draft assignments for `studentId` (including a now-inactive
 * Student); non-empty lists require an active Student and active Duty types.
 */
export async function setDraftStudentDuties(
  supabase: Supabase,
  draftId: number,
  studentId: number,
  dutyTypeIds: readonly number[],
): Promise<void> {
  const uniqueIds = [...new Set(dutyTypeIds.map((id) => idArg(id)))];
  const { error } = await supabase.rpc("set_draft_student_duties", {
    p_draft_id: idArg(draftId),
    p_student_id: idArg(studentId),
    p_duty_type_ids: uniqueIds,
  });
  throwFor(error, {
    P0002: "duties.errors.noDraft",
    "22023": "duties.errors.cannotAssign",
    "23503": "errors.invalidSelection",
  });
}

/**
 * Fairly assigns one active Duty to every active Student who currently has no assignment in the
 * open draft, using the live Fairness Tally window (`last10` / `last20` / `all`) and balancing
 * live Coverage across active Duty types. Existing draft assignments, inactive Students, and
 * retired Duty types are untouched, and zero audit_log entries are written before publish.
 */
export async function fairAssignUnassignedDraftStudents(
  supabase: Supabase,
  draftId: number,
  window: FairnessWindow = DEFAULT_FAIRNESS_WINDOW,
): Promise<DutyAssignment[]> {
  const validDraftId = idArg(draftId);
  const { data: staff } = check(await supabase.rpc("is_staff"));
  if (!staff) throw new UserError("errors.forbidden");

  const draft = await draftPlan(supabase);
  if (!draft || draft.plan.id !== validDraftId) {
    throw new UserError("duties.errors.noDraft");
  }

  const [allDutyTypes, roundsData] = await Promise.all([
    dutyTypes(supabase),
    publishedRounds(supabase),
  ]);
  const students =
    roundsData.rounds.length > 0 ? roundsData.students : await planStudents(supabase);

  const planned = planFairDraftAssignments({
    rounds: roundsData.rounds,
    draft,
    dutyTypes: allDutyTypes,
    students,
    window,
  });
  if (planned.length === 0) return [];

  const { error } = await supabase.from("duty_assignments").insert(
    planned.map((a) => ({
      duty_plan_id: validDraftId,
      duty_type_id: a.dutyTypeId,
      student_id: a.studentId,
    })),
  );
  throwFor(error, {
    "23505": "duties.errors.alreadyAssigned",
    "22023": "duties.errors.cannotAssign",
    "23503": "errors.invalidSelection",
  });
  return planned;
}

/** Discards the open draft Duty plan cleanly without touching the active plan. */
export async function discardDutyPlanDraft(supabase: Supabase, draftId: number): Promise<void> {
  const { data, error } = await supabase
    .from("duty_plans")
    .delete()
    .eq("id", idArg(draftId))
    .eq("status", "draft")
    .select("id");
  throwFor(error, { "22023": "duties.errors.noDraft" });
  if (!data?.length) throw new UserError("duties.errors.noDraft");
}

type RawChangedStudent = {
  student_id?: unknown;
  duty_type_ids?: unknown;
  duty_names?: unknown;
  previous_duty_type_ids?: unknown;
  previous_duty_names?: unknown;
};

/**
 * Atomically archives the previous active plan (if any), promotes the open draft to active,
 * settles & notifies each affected active Student account, and returns the newly active plan id
 * plus the exact list of active Students whose Duties changed.
 */
export async function publishDutyPlanDraft(supabase: Supabase): Promise<PublishDutyPlanResult> {
  const { data, error } = await supabase.rpc("publish_duty_plan_draft");
  throwFor(error, {
    P0002: "duties.errors.noDraft",
    "23514": "duties.errors.inactiveStudentsInDraft",
    "55000": "duties.errors.retiredDutyTypesInDraft",
  });
  const raw = (data ?? {}) as {
    plan_id?: unknown;
    archived_plan_id?: unknown;
    changed_students?: unknown;
  };
  const rawChanged = Array.isArray(raw.changed_students) ? (raw.changed_students as RawChangedStudent[]) : [];
  const changedStudents: ChangedStudent[] = rawChanged.map((row) => ({
    studentId: Number(row.student_id),
    dutyTypeIds: Array.isArray(row.duty_type_ids) ? row.duty_type_ids.map(Number) : [],
    dutyNames: Array.isArray(row.duty_names) ? row.duty_names.map(String) : [],
    previousDutyTypeIds: Array.isArray(row.previous_duty_type_ids) ? row.previous_duty_type_ids.map(Number) : [],
    previousDutyNames: Array.isArray(row.previous_duty_names) ? row.previous_duty_names.map(String) : [],
  }));
  await notifyAffectedDutyStudents(changedStudents);
  return {
    planId: Number(raw.plan_id),
    archivedPlanId: raw.archived_plan_id == null ? null : Number(raw.archived_plan_id),
    changedStudents,
  };
}
