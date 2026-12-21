// Duties' managed catalog of Duty areas and Duty types (Spec #134, #147).
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets staff read
// and only admins write, while the database enforces trimmed length bounds, uppercase 1–4 char
// alphanumeric short codes, case-insensitive uniqueness, protected default Duty area, and
// admin-only reordering / deleting / retiring RPCs.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import { notifyAffectedDutyStudents } from "./notifications";
import {
  DUTY_AREA_NAME_MAX,
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  isRep,
  rotatingDutyTypes,
  suggestDutyTypeCode,
  toDutyKind,
  validateDutyAreaInput,
  validateDutyTypeCode,
  validateDutyTypeInput,
  type AffectedDutyStudent,
  type DutyArea,
  type DutyAreaInput,
  type DutyKind,
  type DutyType,
  type DutyTypeAssignmentCounts,
  type DutyTypeInput,
  type RetireDutyTypeResult,
} from "./duty-types-validation";

export {
  DUTY_AREA_NAME_MAX,
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  isRep,
  rotatingDutyTypes,
  suggestDutyTypeCode,
  validateDutyAreaInput,
  validateDutyTypeCode,
  validateDutyTypeInput,
  type AffectedDutyStudent,
  type DutyArea,
  type DutyAreaInput,
  type DutyKind,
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

const TYPE_WRITE_ERRORS: Record<string, UserError["key"]> = {
  "23505": "duties.errors.nameTaken",
  "23514": "errors.nameRequired",
  "23503": "errors.invalidSelection",
};

const TYPE_DELETE_ERRORS: Record<string, UserError["key"]> = {
  "23503": "duties.errors.inUse",
};

const AREA_ERRORS: Record<string, UserError["key"]> = {
  "23505": "duties.errors.areaNameTaken",
  "23514": "errors.nameRequired",
  "23001": "duties.errors.cannotDeleteDefaultArea",
  "22023": "errors.invalidSelection",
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
  throwFor(error, TYPE_WRITE_ERRORS);
}

/** Every Duty area in canonical display order (position, name, id). */
export async function dutyAreas(supabase: Supabase): Promise<DutyArea[]> {
  let query = supabase.from("duty_areas").select("id, name, position, is_default");
  for (const [column, opts] of ORDER) query = query.order(column, opts);
  const { data } = check(await query);
  return data.map((row) => ({
    id: row.id,
    name: row.name,
    position: row.position,
    isDefault: row.is_default,
  }));
}

async function nextAreaPosition(supabase: Supabase): Promise<number> {
  const { data } = check(
    await supabase.from("duty_areas").select("position").order("position", { ascending: false }).limit(1),
  );
  return (data[0]?.position ?? 0) + 1;
}

/** Adds a Duty area at the end of the list; returns its id. */
export async function addDutyArea(supabase: Supabase, input: DutyAreaInput): Promise<number> {
  const { name } = validateDutyAreaInput(input);
  const position = await nextAreaPosition(supabase);
  const { data, error } = await supabase
    .from("duty_areas")
    .insert({ name, position })
    .select("id")
    .single();
  throwFor(error, AREA_ERRORS);
  return data!.id;
}

/** Renames a Duty area in place (allowed for the default Duty area too). */
export async function renameDutyArea(supabase: Supabase, id: number, input: DutyAreaInput): Promise<void> {
  const { name } = validateDutyAreaInput(input);
  const { data, error } = await supabase
    .from("duty_areas")
    .update({ name })
    .eq("id", idArg(id))
    .select("id");
  throwFor(error, AREA_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Moves a Duty area one place up or down; at an end of the list nothing changes. */
export async function moveDutyArea(supabase: Supabase, id: number, up: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc("move_duty_area", { p_id: idArg(id), p_up: up });
  throwFor(error, AREA_ERRORS);
  return Boolean(data);
}

/**
 * Deletes a non-default Duty area, appending all of its Duty types (active and retired) to the end
 * of the default Duty area in their existing relative order. Returns the number of moved Duty types.
 */
export async function deleteDutyArea(supabase: Supabase, id: number): Promise<number> {
  const { data, error } = await supabase.rpc("delete_duty_area", { p_id: idArg(id) });
  throwFor(error, AREA_ERRORS);
  return Number(data ?? 0);
}

/**
 * Every Duty type, retired ones included, in canonical display order: Duty area (position, name,
 * id), then Duty type (position, name, id), then every Rep (position, name, id).
 */
export async function dutyTypes(supabase: Supabase): Promise<DutyType[]> {
  let areaQuery = supabase.from("duty_areas").select("id, name, position, is_default");
  for (const [column, opts] of ORDER) areaQuery = areaQuery.order(column, opts);

  let typeQuery = supabase
    .from("duty_types")
    .select("id, name, code, description, kind, area_id, position, retired_at");
  for (const [column, opts] of ORDER) typeQuery = typeQuery.order(column, opts);

  const [{ data: areas }, { data: rows }] = await Promise.all([
    areaQuery.then(check),
    typeQuery.then(check),
  ]);

  const byArea = new Map<number | null, typeof rows>();
  for (const row of rows) {
    const key = toDutyKind(row.kind) === "rep" ? null : row.area_id;
    const bucket = byArea.get(key);
    if (bucket) bucket.push(row);
    else byArea.set(key, [row]);
  }

  const entry = (row: (typeof rows)[number], area: (typeof areas)[number] | null): DutyType => ({
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description,
    kind: toDutyKind(row.kind),
    areaId: area?.id ?? null,
    areaName: area?.name ?? null,
    areaPosition: area?.position ?? null,
    position: row.position,
    retiredAt: row.retired_at,
  });

  return [
    ...areas.flatMap((area) => (byArea.get(area.id) ?? []).map((row) => entry(row, area))),
    ...(byArea.get(null) ?? []).map((row) => entry(row, null)),
  ];
}

/** The next position at the end of a Duty area. */
async function nextPositionInArea(supabase: Supabase, areaId: number): Promise<number> {
  const { data } = check(
    await supabase.from("duty_types").select("position").eq("area_id", areaId).order("position", { ascending: false }).limit(1),
  );
  return (data[0]?.position ?? 0) + 1;
}

/** The next position at the end of the Reps. */
async function nextRepPosition(supabase: Supabase): Promise<number> {
  const { data } = check(
    await supabase.from("duty_types").select("position").eq("kind", "rep").order("position", { ascending: false }).limit(1),
  );
  return (data[0]?.position ?? 0) + 1;
}

async function resolveDefaultAreaId(supabase: Supabase): Promise<number | null> {
  const { data } = check(
    await supabase.from("duty_areas").select("id").eq("is_default", true).limit(1),
  );
  return data[0]?.id ?? null;
}

/**
 * Adds a Duty type: a Duty at the end of its Duty area (default area when omitted), or a Rep at
 * the end of the Reps with no Duty area. Returns its id.
 */
export async function addDutyType(supabase: Supabase, input: DutyTypeInput): Promise<number> {
  const { name, code, description } = validateDutyTypeInput(input);

  const placement = await placeNewDutyType(supabase, input);
  const { data, error } = await supabase
    .from("duty_types")
    .insert({ name, code, description, ...placement })
    .select("id")
    .single();
  throwDutyTypeError(error);
  return data!.id;
}

/** Where a new Duty type goes: its kind, Duty area and position. */
async function placeNewDutyType(
  supabase: Supabase,
  input: DutyTypeInput,
): Promise<{ kind: DutyKind; area_id: number | null; position: number }> {
  if (input.kind === "rep") {
    return { kind: "rep", area_id: null, position: await nextRepPosition(supabase) };
  }
  const explicitAreaId = input.areaId !== undefined ? idArg(input.areaId) : null;
  const areaId = explicitAreaId ?? (await resolveDefaultAreaId(supabase));
  // Non-staff callers (e.g. Student accounts) cannot read duty_areas; let INSERT hit RLS cleanly.
  if (areaId === null) return { kind: "duty", area_id: 0, position: 1 };
  return { kind: "duty", area_id: areaId, position: await nextPositionInArea(supabase, areaId) };
}

/**
 * Updates a Duty type's name, short code, optional instructions, and optionally its Duty area.
 * Moving to a different Duty area appends the Duty type to the end of the target area. The kind
 * never changes, and a Rep ignores `areaId`.
 */
export async function updateDutyType(supabase: Supabase, id: number, input: DutyTypeInput): Promise<void> {
  const { name, code, description } = validateDutyTypeInput(input);
  const targetId = idArg(id);

  let patch: {
    name: string;
    code: string;
    description: string | null;
    area_id?: number;
    position?: number;
  } = { name, code, description };

  if (input.areaId !== undefined) {
    const nextAreaId = idArg(input.areaId);
    const { data: current } = check(
      await supabase.from("duty_types").select("kind, area_id").eq("id", targetId).maybeSingle(),
    );
    if (!current) throw new UserError("errors.invalidSelection");
    if (current.kind !== "rep" && current.area_id !== nextAreaId) {
      const position = await nextPositionInArea(supabase, nextAreaId);
      patch = { ...patch, area_id: nextAreaId, position };
    }
  }

  const { data, error } = await supabase
    .from("duty_types")
    .update(patch)
    .eq("id", targetId)
    .select("id");
  throwDutyTypeError(error);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/**
 * Moves a Duty type one place up or down within its Duty area (a Rep among Reps); at an end
 * nothing changes.
 */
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
  throwFor(error, TYPE_DELETE_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}
