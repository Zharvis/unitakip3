// Standing Duty plans & assignments DAL (Spec #134, Ticket #136).
//
// Every function takes the caller's Supabase client and relies on RLS + database RPCs: Staff
// (is_staff()) read all plans and mutate only the singleton open draft; anon, pending, and Student
// accounts have zero direct access to duty_plans / duty_assignments.
import "server-only";
import { cache } from "react";
import { UserError, check, idArg, parsePublicId, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { dutyTypes } from "./duty-types";
import { isRotatingDutyType, type DutyType } from "./duty-types-validation";
import { pickFairStudentForDuty, planFairDraftAssignments, type FairAssignInput } from "./fair-assign";
import { notifyChangedDutyStudents } from "./notifications";
import {
  DEFAULT_FAIRNESS_WINDOW,
  DUTY_PLAN_TITLE_MAX,
  validatePlanTitle,
  type ArchivedDutyPlanSummary,
  type ChangedStudent,
  type DraftRoundColumn,
  type DutyAssignment,
  type DutyPlanMeta,
  type DutyPlanStatus,
  type DutyPlanStudent,
  type FairnessWindow,
  type PublishDutyPlanResult,
  type PublishedRound,
} from "./plans-model";
import { buildCoverage, type CoverageSummary } from "./workspace-model";

export {
  DUTY_PLAN_TITLE_MAX,
  validatePlanTitle,
  type ArchivedDutyPlanSummary,
  type ChangedStudent,
  type DraftRoundColumn,
  type CoverageSummary,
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

export type ArchivedDutyPlanDetail = {
  plan: DutyPlanMeta;
  roundNumber: number;
  assignments: DutyAssignment[];
  students: DutyPlanStudent[];
};

export type PublishedRoundsData = {
  rounds: PublishedRound[];
  students: DutyPlanStudent[];
};

export type StudentPanelDuties = {
  /** The active Duty plan. */
  plan: Pick<DutyPlanMeta, "id" | "title" | "publishedAt">;
  /** The Student's Duties on it, in canonical Duty order (Duty area, then Duty type). */
  duties: DutyType[];
};

export type DraftWorkspace = PublishedRoundsData & {
  draft: DutyPlanDetail;
};

const DEFAULT_PAGE_SIZE = 1000;
const ID_CHUNK_SIZE = 100;

function normalizePageSize(pageSize?: number): number {
  if (pageSize == null || !Number.isFinite(pageSize)) return DEFAULT_PAGE_SIZE;
  return Math.max(1, Math.min(DEFAULT_PAGE_SIZE, Math.floor(pageSize)));
}

async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: Parameters<typeof check>[0]["error"] }>,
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
  public_id: string;
  status: DutyPlanStatus;
  title: string | null;
  published_at: string | null;
  published_by: string | null;
  created_at: string;
  updated_at: string;
  publisher: { full_name: string | null } | null;
};

type StudentRow = { id: number; first_name: string; last_name: string; is_active: boolean };
type MembershipRow = { student_id: number; group_id: number };

const PLAN_SELECT =
  "id, public_id, status, title, published_at, published_by, created_at, updated_at, publisher:profiles!duty_plans_published_by_fkey(full_name)";

function mapPlan(row: PlanRow): DutyPlanMeta {
  return {
    id: row.id,
    publicId: row.public_id,
    status: row.status,
    title: row.title,
    publishedAt: row.published_at,
    publishedBy: row.published_by,
    publishedByName: row.publisher?.full_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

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

async function fetchAssignmentsByPlanIds(
  supabase: Supabase,
  planIds: readonly number[],
  pageSize: number,
): Promise<Map<number, DutyAssignment[]>> {
  const uniqueIds = [...new Set(planIds)];
  const byPlan = new Map<number, DutyAssignment[]>();
  if (uniqueIds.length === 0) return byPlan;

  for (const chunk of chunkIds(uniqueIds)) {
    const rows = await fetchAllPages<{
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

    for (const row of rows) {
      let list = byPlan.get(row.duty_plan_id);
      if (!list) {
        list = [];
        byPlan.set(row.duty_plan_id, list);
      }
      list.push({ dutyTypeId: row.duty_type_id, studentId: row.student_id });
    }
  }

  return byPlan;
}

/**
 * Every assignment of the published (active and archived) Duty plans, by plan. It filters on the
 * plan's status through the join, so it needs no plan ids and can run beside the plans read.
 */
async function fetchPublishedAssignments(
  supabase: Supabase,
  pageSize: number,
): Promise<Map<number, DutyAssignment[]>> {
  const rows = await fetchAllPages<{ duty_plan_id: number; duty_type_id: number; student_id: number }>(
    (from, to) =>
      supabase
        .from("duty_assignments")
        .select("duty_plan_id, duty_type_id, student_id, plan:duty_plans!inner(status)")
        .in("plan.status", ["active", "archived"])
        .order("id", { ascending: true })
        .range(from, to),
    pageSize,
  );
  const byPlan = new Map<number, DutyAssignment[]>();
  for (const row of rows) {
    const assignment = { dutyTypeId: row.duty_type_id, studentId: row.student_id };
    const list = byPlan.get(row.duty_plan_id);
    if (list) list.push(assignment);
    else byPlan.set(row.duty_plan_id, [assignment]);
  }
  return byPlan;
}

async function fetchActiveStudentIds(
  supabase: Supabase,
  studentIds: readonly number[],
  pageSize: number,
): Promise<Set<number>> {
  const uniqueIds = [...new Set(studentIds)];
  const activeIds = new Set<number>();
  if (uniqueIds.length === 0) return activeIds;

  for (const chunk of chunkIds(uniqueIds)) {
    const rows = await fetchAllPages<{ id: number }>(
      (from, to) =>
        supabase
          .from("students")
          .select("id")
          .in("id", chunk)
          .eq("is_active", true)
          .order("id", { ascending: true })
          .range(from, to),
      pageSize,
    );
    for (const row of rows) activeIds.add(row.id);
  }

  return activeIds;
}

async function studentsByIds(
  supabase: Supabase,
  studentIds: readonly number[],
  pageSize: number,
): Promise<DutyPlanStudent[]> {
  const uniqueIds = [...new Set(studentIds)];
  if (uniqueIds.length === 0) return [];

  const studentRows: StudentRow[] = [];
  const membershipRows: MembershipRow[] = [];

  for (const chunk of chunkIds(uniqueIds)) {
    const [chunkStudents, chunkMemberships] = await Promise.all([
      fetchAllPages<StudentRow>(
        (from, to) =>
          supabase
            .from("students")
            .select("id, first_name, last_name, is_active")
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        pageSize,
      ),
      fetchAllPages<MembershipRow>(
        (from, to) =>
          supabase
            .from("group_members")
            .select("student_id, group_id")
            .in("student_id", chunk)
            .order("student_id", { ascending: true })
            .order("group_id", { ascending: true })
            .range(from, to),
        pageSize,
      ),
    ]);
    studentRows.push(...chunkStudents);
    membershipRows.push(...chunkMemberships);
  }

  return toPlanStudents(studentRows, membershipRows);
}

type Roster = { activeRows: StudentRow[]; membershipRows: MembershipRow[] };

/** Every active Student and every Group/Club membership: what a plan's Student list starts from. */
async function fetchRoster(supabase: Supabase, pageSize: number): Promise<Roster> {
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
  return { activeRows, membershipRows };
}

/** The roster's Students plus those of `extraStudentIds` it lacks (inactive ones a plan still names). */
async function planStudents(
  supabase: Supabase,
  { activeRows, membershipRows }: Roster,
  extraStudentIds: Iterable<number>,
  pageSize: number,
): Promise<DutyPlanStudent[]> {
  const seen = new Set(activeRows.map((s) => s.id));
  const missingIds = [...new Set(extraStudentIds)].filter((id) => !seen.has(id));

  const extraRows = await Promise.all(
    chunkIds(missingIds).map((chunk) =>
      fetchAllPages<StudentRow>(
        (from, to) =>
          supabase
            .from("students")
            .select("id, first_name, last_name, is_active")
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to),
        pageSize,
      ),
    ),
  );

  return toPlanStudents([...activeRows, ...extraRows.flat()], membershipRows);
}

async function publishedRoundNumbers(
  supabase: Supabase,
  pageSize: number,
): Promise<Map<number, number>> {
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

async function planByStatus(
  supabase: Supabase,
  status: "active" | "draft",
  pageSize: number,
): Promise<DutyPlanDetail | null> {
  const plan = await planMetaByStatus(supabase, status);
  if (!plan) return null;
  const byPlan = await fetchAssignmentsByPlanIds(supabase, [plan.id], pageSize);
  return { plan, assignments: byPlan.get(plan.id) ?? [] };
}

async function planMetaByStatus(
  supabase: Supabase,
  status: "active" | "draft",
): Promise<DutyPlanMeta | null> {
  const { data } = check(
    await supabase.from("duty_plans").select(PLAN_SELECT).eq("status", status).maybeSingle(),
  );
  return data ? mapPlan(data as PlanRow) : null;
}

/** The shared open draft Duty plan and its assignments, or null when no draft is open. */
export async function draftPlan(
  supabase: Supabase,
  options: { pageSize?: number } = {},
): Promise<DutyPlanDetail | null> {
  return planByStatus(supabase, "draft", normalizePageSize(options.pageSize));
}

/** The active Duty plan's metadata without its assignments, or null if none is published yet. */
export async function activePlanMeta(supabase: Supabase): Promise<DutyPlanMeta | null> {
  return planMetaByStatus(supabase, "active");
}

/**
 * The active Duty plan with its assignments and the Students they name (inactive ones included),
 * or null when no Duty plan is active. Staff's staff Home reads it without loading every round.
 */
export async function activePlanWithStudents(
  supabase: Supabase,
): Promise<(DutyPlanDetail & { students: DutyPlanStudent[] }) | null> {
  const pageSize = normalizePageSize();
  const active = await planByStatus(supabase, "active", pageSize);
  if (!active) return null;
  const students = await studentsByIds(
    supabase,
    active.assignments.map((a) => a.studentId),
    pageSize,
  );
  return { ...active, students };
}

/** The open draft Duty plan's metadata without its assignments, or null when no draft is open. */
export async function draftPlanMeta(supabase: Supabase): Promise<DutyPlanMeta | null> {
  return planMetaByStatus(supabase, "draft");
}

/**
 * Duties' Student panel (ADR 0011): the Duties of Student `studentId` on the active Duty plan, as
 * Staff see them on the Student page, or null when no Duty plan is active. A draft's assignments
 * and those of archived Duty plans are left out. (The Student account's own view goes through
 * `my_duties()` in `student-duties.ts`, which resolves the caller, so it cannot serve this.)
 */
export async function forStudentPanel(
  supabase: Supabase,
  studentId: number,
): Promise<StudentPanelDuties | null> {
  const plan = await activePlanMeta(supabase);
  if (!plan) return null;

  const [{ data: assignments }, catalog] = await Promise.all([
    supabase
      .from("duty_assignments")
      .select("duty_type_id")
      .eq("duty_plan_id", plan.id)
      .eq("student_id", idArg(studentId))
      .then(check),
    dutyTypes(supabase),
  ]);
  const assigned = new Set(assignments.map((a) => a.duty_type_id));

  return {
    plan: { id: plan.id, title: plan.title, publishedAt: plan.publishedAt },
    // Retiring a Duty type clears its assignments from the active Duty plan; a row that outlived
    // that is still not a Duty anyone holds.
    duties: catalog.filter((d) => assigned.has(d.id) && d.retiredAt === null),
  };
}

/** Lightweight check for whether a shared draft Duty plan is currently open. */
export async function hasOpenDraft(supabase: Supabase): Promise<boolean> {
  const { data } = check(
    await supabase.from("duty_plans").select("id").eq("status", "draft").maybeSingle(),
  );
  return data !== null;
}

/**
 * Live Coverage summary for the current active Duty plan (or null if no active plan exists),
 * evaluating active Duty types and currently active Students.
 *
 * Memoised per request with React's `cache()` (keyed by the client and page size): Home reads it
 * for both its needs-attention gaps (Home's row and the navigation badge) and the Duties part and runs the coverage queries once. Outside a
 * render (Server Actions, tests) every call queries.
 */
export async function activePlanCoverage(
  supabase: Supabase,
  options: { pageSize?: number } = {},
): Promise<CoverageSummary | null> {
  return cachedActivePlanCoverage(supabase, normalizePageSize(options.pageSize));
}

const cachedActivePlanCoverage = cache(
  async (supabase: Supabase, pageSize: number): Promise<CoverageSummary | null> => {
    const [active, allTypes] = await Promise.all([
      planByStatus(supabase, "active", pageSize),
      dutyTypes(supabase),
    ]);
    if (!active) return null;

    const activeStudentIds = await fetchActiveStudentIds(
      supabase,
      active.assignments.map((a) => a.studentId),
      pageSize,
    );
    return buildCoverage(allTypes, active.assignments, activeStudentIds);
  },
);

/** Summarises an archived plan's distinct covered Duty types and total vs currently active Students. */
export function summarizeArchivedPlan(
  plan: DutyPlanMeta,
  roundNumber: number,
  assignments: readonly DutyAssignment[],
  activeStudentIds: ReadonlySet<number>,
): ArchivedDutyPlanSummary {
  const dutyTypeIds = new Set<number>();
  const studentIds = new Set<number>();
  const activeAssignedIds = new Set<number>();

  for (const a of assignments) {
    dutyTypeIds.add(a.dutyTypeId);
    studentIds.add(a.studentId);
    if (activeStudentIds.has(a.studentId)) {
      activeAssignedIds.add(a.studentId);
    }
  }

  return {
    plan,
    roundNumber,
    coveredDutyTypeCount: dutyTypeIds.size,
    assignedStudentCount: studentIds.size,
    assignedActiveStudentCount: activeAssignedIds.size,
  };
}

/**
 * All archived Duty plans newest first (`published_at desc, id desc`) with sequential round
 * numbers (`#1..#N`) and assignment summaries, paginated past PostgREST's 1,000-row cap.
 */
export async function archivedPlans(
  supabase: Supabase,
  options: { pageSize?: number } = {},
): Promise<ArchivedDutyPlanSummary[]> {
  // The same read as `publishedRounds`: a page showing both (the Duties page and its archive
  // card) loads the rounds once.
  const { rounds, students } = await publishedRounds(supabase, options);
  const activeStudentIds = new Set(students.filter((s) => s.isActive).map((s) => s.id));
  return rounds
    .filter((round) => round.plan.status === "archived")
    .reverse()
    .map((round) =>
      summarizeArchivedPlan(round.plan, round.roundNumber, round.assignments, activeStudentIds),
    );
}

async function archivedPlanWhere(
  supabase: Supabase,
  filter: { column: "id"; value: number } | { column: "public_id"; value: string },
  pageSize: number,
): Promise<ArchivedDutyPlanDetail | null> {
  const { data: planRow } = check(
    await supabase
      .from("duty_plans")
      .select(PLAN_SELECT)
      .eq(filter.column, filter.value)
      .eq("status", "archived")
      .maybeSingle(),
  );
  if (!planRow) return null;

  const [byPlan, roundNumbers] = await Promise.all([
    fetchAssignmentsByPlanIds(supabase, [planRow.id], pageSize),
    publishedRoundNumbers(supabase, pageSize),
  ]);
  const roundNumber = roundNumbers.get(planRow.id);
  if (roundNumber == null) return null;

  const assignments = byPlan.get(planRow.id) ?? [];
  const students = await studentsByIds(
    supabase,
    assignments.map((a) => a.studentId),
    pageSize,
  );

  return {
    plan: mapPlan(planRow as PlanRow),
    roundNumber,
    assignments,
    students,
  };
}

/**
 * One archived Duty plan with its sequential round number, paginated assignments, and assigned
 * Students (with Group/Club ids), or null if missing, draft, or active.
 */
export async function archivedPlan(
  supabase: Supabase,
  id: number,
  options: { pageSize?: number } = {},
): Promise<ArchivedDutyPlanDetail | null> {
  return archivedPlanWhere(supabase, { column: "id", value: idArg(id) }, normalizePageSize(options.pageSize));
}

/**
 * Resolves an archived Duty plan by its URL `public_id`; returns null for malformed IDs,
 * missing rows, active/draft plans, or non-Staff callers.
 */
export async function archivedPlanByPublicId(
  supabase: Supabase,
  publicId: string,
  options: { pageSize?: number } = {},
): Promise<ArchivedDutyPlanDetail | null> {
  const parsed = parsePublicId(publicId);
  if (parsed === null) return null;
  return archivedPlanWhere(supabase, { column: "public_id", value: parsed }, normalizePageSize(options.pageSize));
}

/**
 * Chronological published rounds plus the Students they (and `extraStudentIds`) need. The plans,
 * their assignments and the roster are read side by side; only inactive Students a round still
 * names cost a second step.
 */
async function loadPublishedRounds(
  supabase: Supabase,
  extraStudentIds: readonly number[],
  pageSize: number,
): Promise<PublishedRoundsData> {
  const [planRows, byPlan, roster] = await Promise.all([
    fetchAllPages<PlanRow>(
      (from, to) =>
        supabase
          .from("duty_plans")
          .select(PLAN_SELECT)
          .in("status", ["active", "archived"])
          .order("published_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      pageSize,
    ),
    fetchPublishedAssignments(supabase, pageSize),
    fetchRoster(supabase, pageSize),
  ]);
  if (planRows.length === 0) {
    const { data: staff } = check(await supabase.rpc("is_staff"));
    if (!staff) return { rounds: [], students: [] };
    const students = await planStudents(supabase, roster, extraStudentIds, pageSize);
    return { rounds: [], students };
  }

  const rounds: PublishedRound[] = planRows.map((row, idx) => ({
    roundNumber: idx + 1,
    plan: mapPlan(row),
    assignments: byPlan.get(row.id) ?? [],
  }));

  const referencedStudentIds = new Set<number>(extraStudentIds);
  for (const round of rounds) {
    for (const a of round.assignments) referencedStudentIds.add(a.studentId);
  }
  const students = await planStudents(supabase, roster, referencedStudentIds, pageSize);

  return { rounds, students };
}

/** `loadPublishedRounds` without extra Students, once per render for a client and page size. */
const cachedPublishedRounds = cache(
  (supabase: Supabase, pageSize: number): Promise<PublishedRoundsData> =>
    loadPublishedRounds(supabase, [], pageSize),
);

/**
 * Loads all published Duty plans (`active` and `archived`) in chronological order
 * (`published_at asc, id asc`) with sequential round numbers (`1..N`), all their assignments
 * (chunked & paginated past PostgREST's 1,000-row cap), and the required Students (all active
 * Students plus any inactive Students referenced by published rounds).
 * For Staff on a brand-new facility with zero published rounds, still returns all active Students;
 * non-Staff callers receive `{ rounds: [], students: [] }`.
 */
export async function publishedRounds(
  supabase: Supabase,
  options: { pageSize?: number } = {},
): Promise<PublishedRoundsData> {
  return cachedPublishedRounds(supabase, normalizePageSize(options.pageSize));
}

/**
 * The most recent published plan (the active one, else the newest archived) with its round number,
 * without any assignments: enough to offer it as a new plan's start. Null when none is published
 * (or the caller is not Staff).
 */
export async function latestPublishedRound(
  supabase: Supabase,
): Promise<Pick<PublishedRound, "plan" | "roundNumber"> | null> {
  let plan = await planMetaByStatus(supabase, "active");
  if (!plan) {
    const { data } = check(
      await supabase
        .from("duty_plans")
        .select(PLAN_SELECT)
        .eq("status", "archived")
        .order("published_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle(),
    );
    plan = data ? mapPlan(data as PlanRow) : null;
  }
  if (!plan?.publishedAt) return null;
  // Its round number counts the published plans up to it, in `publishedRounds`' order.
  const at = `"${plan.publishedAt}"`;
  const { count } = check(
    await supabase
      .from("duty_plans")
      .select("id", { count: "exact", head: true })
      .in("status", ["active", "archived"])
      .or(`published_at.lt.${at},and(published_at.eq.${at},id.lte.${plan.id})`),
  );
  return { plan, roundNumber: count ?? 1 };
}

/**
 * Everything the Draft editor reads: the open draft Duty plan with its assignments, the published
 * rounds, and every Student either names. That includes a Student made inactive after being
 * assigned in the draft, so the editor can show (and clear) the assignment that blocks publish.
 * Null when no draft is open (or the caller is not Staff).
 */
export async function draftWorkspace(
  supabase: Supabase,
  options: { pageSize?: number } = {},
): Promise<DraftWorkspace | null> {
  const pageSize = normalizePageSize(options.pageSize);
  const draft = await planByStatus(supabase, "draft", pageSize);
  if (!draft) return null;
  const { rounds, students } = await loadPublishedRounds(
    supabase,
    draft.assignments.map((a) => a.studentId),
    pageSize,
  );
  return { draft, rounds, students };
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
 * What fairness decides from, read fresh from current state for the open draft `draftId`: published
 * plans, Scheduled plans, all Duty types and the Students. Staff only.
 */
async function fairnessInput(
  supabase: Supabase,
  draftId: number,
  window: FairnessWindow,
): Promise<FairAssignInput> {
  const { data: staff } = check(await supabase.rpc("is_staff"));
  if (!staff) throw new UserError("errors.forbidden");

  const draft = await draftPlan(supabase);
  if (!draft || draft.plan.id !== draftId) {
    throw new UserError("duties.errors.noDraft");
  }

  const [allDutyTypes, { rounds, students }, { planned }] = await Promise.all([
    dutyTypes(supabase),
    publishedRounds(supabase),
    plannedRoundDetails(supabase),
  ]);
  return { rounds, planned, draft, dutyTypes: allDutyTypes, students, window };
}

const INSERT_ASSIGNMENT_ERRORS = {
  "23505": "duties.errors.alreadyAssigned",
  "22023": "duties.errors.cannotAssign",
  "23503": "errors.invalidSelection",
} as const;

/**
 * Fairly assigns one active Duty to every active Student who currently has no assignment in the
 * open draft by the fairness order over what the Fairness tally counts (published plans in the
 * window, `last10` / `last20` / `all`, plus Scheduled plans), balancing live Coverage across
 * active Duty types. Existing draft assignments, inactive Students, and
 * retired Duty types are untouched.
 */
export async function fairAssignUnassignedDraftStudents(
  supabase: Supabase,
  draftId: number,
  window: FairnessWindow = DEFAULT_FAIRNESS_WINDOW,
): Promise<DutyAssignment[]> {
  const validDraftId = idArg(draftId);
  const planned = planFairDraftAssignments(await fairnessInput(supabase, validDraftId, window));
  if (planned.length === 0) return [];

  const { error } = await supabase.from("duty_assignments").insert(
    planned.map((a) => ({
      duty_plan_id: validDraftId,
      duty_type_id: a.dutyTypeId,
      student_id: a.studentId,
    })),
  );
  throwFor(error, INSERT_ASSIGNMENT_ERRORS);
  return planned;
}

/**
 * Coverage's **+**: adds the fairest active Student with no Duty in the open draft to the active
 * Duty type `dutyTypeId` (never a Rep), picked from current state by the same fairness order as Fair-assign.
 * Returns the assignment (for Undo through `undoFairAssign`), or null when every active Student
 * already has a Duty. A concurrent + press or cell edit that gives the picked Student a Duty first
 * surfaces as `duties.errors.alreadyAssigned` (`add_duty_fair_assignment` locks the draft, then
 * checks). Fair-assign takes no such lock, so a + racing a Fair-assign is not covered.
 */
export async function addFairStudentToDuty(
  supabase: Supabase,
  draftId: number,
  dutyTypeId: number,
  window: FairnessWindow = DEFAULT_FAIRNESS_WINDOW,
): Promise<DutyAssignment | null> {
  const validDraftId = idArg(draftId);
  const validDutyTypeId = idArg(dutyTypeId);
  const input = await fairnessInput(supabase, validDraftId, window);
  if (!isRotatingDutyType(input.dutyTypes, validDutyTypeId)) {
    throw new UserError("duties.errors.cannotAssign");
  }

  const picked = pickFairStudentForDuty({ ...input, dutyTypeId: validDutyTypeId });
  if (!picked) return null;

  // Checks and inserts in one locked step: a press on another Duty type that picked the same
  // Student since this one read the draft is refused there as "already assigned".
  const { error } = await supabase.rpc("add_duty_fair_assignment", {
    p_draft_id: validDraftId,
    p_student_id: picked.studentId,
    p_duty_type_id: picked.dutyTypeId,
  });
  throwFor(error, { ...INSERT_ASSIGNMENT_ERRORS, P0002: "duties.errors.noDraft", "42501": "errors.forbidden" });
  return picked;
}

/**
 * Undoes a fair-assign on the open draft: removes exactly the assignments it added. A Duty given
 * to one of those Students since stays, and an assignment already changed away is left alone.
 */
export async function undoFairAssign(
  supabase: Supabase,
  draftId: number,
  added: readonly DutyAssignment[],
): Promise<void> {
  const validDraftId = idArg(draftId);
  const pairs = added.map((a) => ({ studentId: idArg(a.studentId), dutyTypeId: idArg(a.dutyTypeId) }));
  const { data: staff } = check(await supabase.rpc("is_staff"));
  if (!staff) throw new UserError("errors.forbidden");

  const draft = await draftPlanMeta(supabase);
  if (!draft || draft.id !== validDraftId) throw new UserError("duties.errors.noDraft");
  if (pairs.length === 0) return;

  // One RPC with two arrays: a filter per pair in the URL outgrows its limit in a large Facility.
  const { error } = await supabase.rpc("undo_duty_fair_assign", {
    p_plan_id: validDraftId,
    p_student_ids: pairs.map((p) => p.studentId),
    p_duty_type_ids: pairs.map((p) => p.dutyTypeId),
  });
  throwFor(error, { "22023": "duties.errors.noDraft" });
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
  const changedStudents = await notifyChangedDutyStudents(raw.changed_students);
  return {
    planId: Number(raw.plan_id),
    archivedPlanId: raw.archived_plan_id == null ? null : Number(raw.archived_plan_id),
    changedStudents,
  };
}

export type PlannedRoundDetails = {
  planned: DraftRoundColumn[];
  /** The Students the Planned rounds name, inactive ones included. */
  students: DutyPlanStudent[];
};

/**
 * Planned rounds in publish-time order with their assignments and the Students they name. Read
 * once per render for a client and page size: the Taslak page's draft and its Scheduled
 * publishing section both use them.
 */
export async function plannedRoundDetails(
  supabase: Supabase,
  options: { pageSize?: number } = {},
): Promise<PlannedRoundDetails> {
  return cachedPlannedRoundDetails(supabase, normalizePageSize(options.pageSize));
}

const cachedPlannedRoundDetails = cache(async (supabase: Supabase, pageSize: number): Promise<PlannedRoundDetails> => {
  const metas = await plannedRounds(supabase);
  if (metas.length === 0) return { planned: [], students: [] };
  const byPlan = await fetchAssignmentsByPlanIds(supabase, metas.map((p) => p.id), pageSize);
  const planned = metas.map((plan) => ({ plan, assignments: byPlan.get(plan.id) ?? [] }));
  const students = await studentsByIds(
    supabase,
    planned.flatMap((p) => p.assignments.map((a) => a.studentId)),
    pageSize,
  );
  return { planned, students };
});

/** One Planned round by its URL `public_id`, with assignments and Students; null otherwise. */
export async function plannedRoundByPublicId(
  supabase: Supabase,
  publicId: string,
  options: { pageSize?: number } = {},
): Promise<(DutyPlanDetail & { students: DutyPlanStudent[] }) | null> {
  const parsed = parsePublicId(publicId);
  if (parsed === null) return null;
  const pageSize = normalizePageSize(options.pageSize);
  const { data: row } = check(
    await supabase.from("duty_plans").select(PLAN_SELECT).eq("public_id", parsed).eq("status", "planned").maybeSingle(),
  );
  if (!row) return null;
  const plan = mapPlan(row as PlanRow);
  const assignments = (await fetchAssignmentsByPlanIds(supabase, [plan.id], pageSize)).get(plan.id) ?? [];
  const students = await studentsByIds(supabase, assignments.map((a) => a.studentId), pageSize);
  return { plan, assignments, students };
}

/**
 * Schedules the shared draft as a Planned round (ADR 0018): it will publish itself at `publishAt`,
 * which must be in the future and not taken by another Planned round. The draft slot is freed.
 * Refused like a publish while the draft holds inactive Students or retired Duty types.
 */
export async function schedulePlannedRound(supabase: Supabase, input: { publishAt: string }): Promise<number> {
  if (Number.isNaN(Date.parse(input.publishAt))) throw new UserError("duties.errors.plannedRoundNotInFuture");
  const { data, error } = await supabase.rpc("schedule_duty_plan_draft", { p_publish_at: input.publishAt });
  throwFor(error, {
    DP422: "duties.errors.plannedRoundNotInFuture",
    P0002: "duties.errors.noDraft",
    "23505": "duties.errors.plannedRoundTimeTaken",
    "23514": "duties.errors.inactiveStudentsInDraft",
    "55000": "duties.errors.retiredDutyTypesInDraft",
  });
  return Number(data);
}

/** Planned rounds (ADR 0018) in publish-time order, without assignments; none for Student accounts. */
export async function plannedRounds(supabase: Supabase): Promise<DutyPlanMeta[]> {
  const { data } = check(
    await supabase
      .from("duty_plans")
      .select(PLAN_SELECT)
      .eq("status", "planned")
      .order("published_at", { ascending: true }),
  );
  return (data as PlanRow[]).map(mapPlan);
}

type PlannedRoundRef = { planId: number; expectedUpdatedAt: string };

const PLANNED_ROUND_CHANGED = {
  P0002: "duties.errors.planChanged",
  DP409: "duties.errors.planChanged",
} as const;

/**
 * Publishes a Planned round at once, exactly like publishing the draft: the active plan is archived,
 * the round becomes active now with the caller as publisher, and the active Students whose Duties
 * changed are notified. Refused with `duties.errors.planChanged` if the round changed since loaded.
 */
export async function publishPlannedRoundNow(
  supabase: Supabase,
  { planId, expectedUpdatedAt }: PlannedRoundRef,
): Promise<PublishDutyPlanResult> {
  const { data, error } = await supabase.rpc("publish_planned_round_now", {
    p_plan_id: idArg(planId),
    p_expected_updated_at: expectedUpdatedAt,
  });
  throwFor(error, PLANNED_ROUND_CHANGED);
  const raw = (data ?? {}) as { plan_id?: unknown; archived_plan_id?: unknown; changed_students?: unknown };
  const changedStudents = await notifyChangedDutyStudents(raw.changed_students);
  return {
    planId: Number(raw.plan_id),
    archivedPlanId: raw.archived_plan_id == null ? null : Number(raw.archived_plan_id),
    changedStudents,
  };
}

/** Turns a Planned round back into the shared draft; refused while another draft is open. */
export async function unschedulePlannedRound(
  supabase: Supabase,
  { planId, expectedUpdatedAt }: PlannedRoundRef,
): Promise<void> {
  const { error } = await supabase.rpc("unschedule_planned_round", {
    p_plan_id: idArg(planId),
    p_expected_updated_at: expectedUpdatedAt,
  });
  throwFor(error, { ...PLANNED_ROUND_CHANGED, "23505": "duties.errors.draftExists" });
}

/** Deletes a Planned round and its assignments. Nobody is notified. */
export async function deletePlannedRound(
  supabase: Supabase,
  { planId, expectedUpdatedAt }: PlannedRoundRef,
): Promise<void> {
  const { error } = await supabase.rpc("delete_planned_round", {
    p_plan_id: idArg(planId),
    p_expected_updated_at: expectedUpdatedAt,
  });
  throwFor(error, PLANNED_ROUND_CHANGED);
}

/** Assignments as the Duty plan commands take them: [{ student_id, duty_type_id }]. */
function assignmentsArg(assignments: readonly DutyAssignment[]) {
  return assignments.map((a) => ({ student_id: idArg(a.studentId), duty_type_id: idArg(a.dutyTypeId) }));
}

export type RecordedPastRound = { id: number; publicId: string };

/** Reads the `public_id` for a Duty plan id (for redirecting after a server mutation). */
export async function planPublicId(supabase: Supabase, id: number): Promise<string> {
  const { data } = check(
    await supabase.from("duty_plans").select("public_id").eq("id", idArg(id)).single(),
  );
  return data.public_id;
}

/**
 * Records a past round (ADR 0014): an `archived` Duty plan with the given title, publish time and
 * assignments, created in one step. The publish time must be earlier than the active plan's (or not
 * in the future when no plan is active); later rounds are renumbered. Only active Students and
 * active Duty types can be assigned and at least one assignment is required. The shared draft and
 * the active plan are untouched, and nobody is notified. Returns the new plan's id and publicId.
 */
export async function recordPastRound(
  supabase: Supabase,
  input: { title?: string | null; publishedAt: string; assignments: readonly DutyAssignment[] },
): Promise<RecordedPastRound> {
  const title = validatePlanTitle(input.title);
  if (Number.isNaN(Date.parse(input.publishedAt))) throw new UserError("duties.errors.pastRoundTooLate");
  const { data, error } = await supabase.rpc("record_duty_plan_past_round", {
    // Blank means untitled: the function stores it as null.
    p_title: title ?? "",
    p_published_at: input.publishedAt,
    p_assignments: assignmentsArg(input.assignments),
  });
  throwFor(error, {
    "22008": "duties.errors.pastRoundTooLate",
    "22004": "duties.errors.pastRoundEmpty",
    "22023": "duties.errors.pastRoundCannotAssign",
    "23503": "errors.invalidSelection",
    "23514": "duties.errors.planTitleTooLong",
  });
  const id = Number(data);
  const publicId = await planPublicId(supabase, id);
  return { id, publicId };
}

export type EditPublishedPlanResult = {
  /** False when the save changed nothing (and so wrote nothing). */
  changed: boolean;
  /** Active plan only: the active Students whose Duties changed, already notified. */
  changedStudents: readonly ChangedStudent[];
};

/**
 * Edits a published Duty plan in place (ADR 0014): replaces its full assignment set and changes its
 * title (`undefined` keeps it, a blank string clears it) and publish time (`undefined` keeps it) when
 * given. An archived plan's publish time must stay earlier than the active plan's; the rounds are
 * renumbered. A Planned round's publish time may move to any other free future time (ADR 0018). The
 * active plan's publish time is locked. Only active Students and active Duty types
 * can be added; existing assignments to inactive Students or retired Duty types may stay.
 *
 * `expectedUpdatedAt` is the plan's `updatedAt` as the caller loaded it: if the plan changed (or was
 * deleted) since, nothing happens and `duties.errors.planChanged` is thrown. A save that changes
 * nothing writes nothing. Editing an archived plan notifies nobody; for the active plan the active
 * Students whose Duties changed are notified (as on publish).
 */
export async function editPublishedPlan(
  supabase: Supabase,
  input: {
    planId: number;
    expectedUpdatedAt: string;
    title?: string;
    publishedAt?: string;
    assignments: readonly DutyAssignment[];
  },
): Promise<EditPublishedPlanResult> {
  // Blank clears the title; null tells the function to keep it.
  const title = input.title === undefined ? null : (validatePlanTitle(input.title) ?? "");
  if (input.publishedAt !== undefined && Number.isNaN(Date.parse(input.publishedAt))) {
    throw new UserError("duties.errors.publishTimeTooLate");
  }
  const { data, error } = await supabase.rpc("edit_published_duty_plan", {
    p_plan_id: idArg(input.planId),
    p_expected_updated_at: input.expectedUpdatedAt,
    // Explicit nulls ("keep"): PostgREST resolves the function by the argument names sent.
    p_title: title as string,
    p_published_at: (input.publishedAt ?? null) as string,
    p_assignments: assignmentsArg(input.assignments),
  });
  throwFor(error, {
    P0002: "duties.errors.planChanged",
    DP409: "duties.errors.planChanged",
    "55000": "duties.errors.onlyPublishedEditable",
    DP423: "duties.errors.activePublishTimeLocked",
    DP422: "duties.errors.plannedRoundNotInFuture",
    "22008": "duties.errors.publishTimeTooLate",
    "22023": "duties.errors.planCannotAssign",
    "23503": "errors.invalidSelection",
    "23514": "duties.errors.planTitleTooLong",
  });
  const raw = (data ?? {}) as { changed?: unknown; changed_students?: unknown };
  const changedStudents = await notifyChangedDutyStudents(raw.changed_students);
  return { changed: raw.changed === true, changedStudents };
}

/**
 * Deletes an archived Duty plan and its assignments (ADR 0014), so the round stops counting toward
 * fairness and every later round is renumbered. The active plan and the draft are refused.
 * `expectedUpdatedAt` is the plan's `updatedAt` as the caller loaded it: if the plan changed (or was
 * deleted) since, nothing happens and `duties.errors.planChanged` is thrown.
 */
export async function deleteArchivedPlan(
  supabase: Supabase,
  { planId, expectedUpdatedAt }: { planId: number; expectedUpdatedAt: string },
): Promise<void> {
  const { error } = await supabase.rpc("delete_archived_duty_plan", {
    p_plan_id: idArg(planId),
    p_expected_updated_at: expectedUpdatedAt,
  });
  throwFor(error, {
    P0002: "duties.errors.planChanged",
    DP409: "duties.errors.planChanged",
    "55000": "duties.errors.onlyArchivedDeletable",
  });
}
