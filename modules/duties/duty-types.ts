// Duties' managed catalog of Duty types (Spec #134, #147).
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets staff read
// and only admins write, while the database enforces trimmed length bounds, uppercase 1–4 char
// alphanumeric short codes, case-insensitive uniqueness across active and retired entries, and
// admin-only reordering / retiring RPCs.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { notifyAffectedDutyStudents } from "./notifications";
import {
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  suggestDutyTypeCode,
  validateDutyTypeCode,
  validateDutyTypeInput,
  type AffectedDutyStudent,
  type DutyType,
  type DutyTypeAssignmentCounts,
  type DutyTypeInput,
  type RetireDutyTypeResult,
} from "./duty-types-validation";

export {
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  suggestDutyTypeCode,
  validateDutyTypeCode,
  validateDutyTypeInput,
  type AffectedDutyStudent,
  type DutyType,
  type DutyTypeAssignmentCounts,
  type DutyTypeInput,
  type RetireDutyTypeResult,
};

const ORDER = [
  ["position", { ascending: true }],
  ["name", { ascending: true }],
  ["id", { ascending: true }],
] as const;

const ERRORS: Record<string, UserError["key"]> = {
  "23505": "duties.errors.nameTaken",
  "23514": "errors.nameRequired",
  "23503": "duties.errors.inUse",
};

function throwDutyTypeError(error: { message: string; code?: string; details?: string | null } | null): void {
  if (!error) return;
  const detail = `${error.message ?? ""} ${error.details ?? ""}`;
  if (error.code === "23505" && detail.includes("duty_types_code_ci_idx")) {
    throw new UserError("duties.errors.codeTaken");
  }
  if (error.code === "23514" && detail.includes("duty_types_code_check")) {
    throw new UserError("duties.errors.codeInvalid");
  }
  throwFor(error, ERRORS);
}

/** Every Duty type, retired ones included, in canonical display order (position, name, id). */
export async function dutyTypes(supabase: Supabase): Promise<DutyType[]> {
  let query = supabase.from("duty_types").select("id, name, code, description, position, retired_at");
  for (const [column, opts] of ORDER) query = query.order(column, opts);
  const { data } = check(await query);
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description,
    position: row.position,
    retiredAt: row.retired_at,
  }));
}

async function nextPosition(supabase: Supabase): Promise<number> {
  const { data } = check(
    await supabase.from("duty_types").select("position").order("position", { ascending: false }).limit(1),
  );
  return (data[0]?.position ?? 0) + 1;
}

/** Adds a Duty type at the end of the list; returns its id. */
export async function addDutyType(supabase: Supabase, input: DutyTypeInput): Promise<number> {
  const { name, code, description } = validateDutyTypeInput(input);
  const position = await nextPosition(supabase);
  const { data, error } = await supabase
    .from("duty_types")
    .insert({ name, code, description, position })
    .select("id")
    .single();
  throwDutyTypeError(error);
  return data!.id;
}

/** Updates a Duty type's name, short code, and optional instructions in place. */
export async function updateDutyType(supabase: Supabase, id: number, input: DutyTypeInput): Promise<void> {
  const { name, code, description } = validateDutyTypeInput(input);
  const { data, error } = await supabase
    .from("duty_types")
    .update({ name, code, description })
    .eq("id", idArg(id))
    .select("id");
  throwDutyTypeError(error);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Moves a Duty type one place up or down; at an end of the list nothing changes. */
export async function moveDutyType(supabase: Supabase, id: number, up: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc("move_duty_type", { p_id: idArg(id), p_up: up });
  throwFor(error, { "22023": "errors.invalidSelection" });
  return Boolean(data);
}

/** Counts how many active and draft assignments currently reference each Duty type. */
export async function dutyTypeAssignmentCounts(supabase: Supabase): Promise<DutyTypeAssignmentCounts> {
  const { data: plans } = check(
    await supabase.from("duty_plans").select("id, status").in("status", ["active", "draft"]),
  );
  if (plans.length === 0) return {};

  const statusByPlan = new Map(plans.map((p) => [p.id, p.status]));
  const { data: rows } = check(
    await supabase
      .from("duty_assignments")
      .select("duty_plan_id, duty_type_id")
      .in("duty_plan_id", plans.map((p) => p.id)),
  );

  const counts: DutyTypeAssignmentCounts = {};
  for (const row of rows) {
    const status = statusByPlan.get(row.duty_plan_id);
    if (status !== "active" && status !== "draft") continue;
    const entry = counts[row.duty_type_id] ?? { active: 0, draft: 0 };
    entry[status] += 1;
    counts[row.duty_type_id] = entry;
  }
  return counts;
}

type RawAffectedStudent = {
  student_id?: unknown;
  duty_type_ids?: unknown;
  duty_names?: unknown;
};

/**
 * Retires a Duty type or brings it back, clearing its assignments from the active plan and open
 * draft while leaving archived plans untouched. When retiring removes active-plan assignments,
 * settles and notifies each affected active Student account (`duties_updated` or `duties_cleared`).
 */
export async function retireDutyType(
  supabase: Supabase,
  id: number,
  retired: boolean,
): Promise<RetireDutyTypeResult> {
  const { data, error } = await supabase.rpc("retire_duty_type", { p_id: idArg(id), p_retired: retired });
  throwFor(error, { "22023": "errors.invalidSelection" });
  const result = (data ?? {}) as {
    active_cleared?: unknown;
    draft_cleared?: unknown;
    affected_students?: unknown;
  };
  const rawAffected = Array.isArray(result.affected_students)
    ? (result.affected_students as RawAffectedStudent[])
    : [];
  const affectedStudents: AffectedDutyStudent[] = rawAffected.map((row) => ({
    studentId: Number(row.student_id),
    dutyTypeIds: Array.isArray(row.duty_type_ids) ? row.duty_type_ids.map(Number) : [],
    dutyNames: Array.isArray(row.duty_names) ? row.duty_names.map(String) : [],
  }));
  if (retired && affectedStudents.length > 0) {
    await notifyAffectedDutyStudents(affectedStudents);
  }
  return {
    activeCleared: Number(result.active_cleared ?? 0),
    draftCleared: Number(result.draft_cleared ?? 0),
    affectedStudents,
  };
}

/** Deletes a Duty type that no Duty plan references; referenced ones can only be retired. */
export async function deleteDutyType(supabase: Supabase, id: number): Promise<void> {
  const { data, error } = await supabase.from("duty_types").delete().eq("id", idArg(id)).select("id");
  throwFor(error, ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}
