// Duties' managed catalog of Duty types (Spec #134, Ticket #135).
//
// Every function takes the caller's Supabase client and does no role checks: RLS lets staff read
// and only admins write, while the database enforces trimmed length bounds, case-insensitive
// trimmed uniqueness, and admin-only reordering / retiring RPCs.
import "server-only";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";
import {
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  validateDutyTypeInput,
  type DutyType,
  type DutyTypeInput,
  type RetireDutyTypeResult,
} from "./duty-types-validation";

export {
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  validateDutyTypeInput,
  type DutyType,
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

/** Every Duty type, retired ones included, in canonical display order (position, name, id). */
export async function dutyTypes(supabase: Supabase): Promise<DutyType[]> {
  let query = supabase.from("duty_types").select("id, name, description, position, retired_at");
  for (const [column, opts] of ORDER) query = query.order(column, opts);
  const { data } = check(await query);
  return data.map((row) => ({
    id: row.id,
    name: row.name,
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
  const { name, description } = validateDutyTypeInput(input);
  const position = await nextPosition(supabase);
  const { data, error } = await supabase
    .from("duty_types")
    .insert({ name, description, position })
    .select("id")
    .single();
  throwFor(error, ERRORS);
  return data!.id;
}

/** Updates a Duty type's name and optional instructions in place. */
export async function updateDutyType(supabase: Supabase, id: number, input: DutyTypeInput): Promise<void> {
  const { name, description } = validateDutyTypeInput(input);
  const { data, error } = await supabase
    .from("duty_types")
    .update({ name, description })
    .eq("id", idArg(id))
    .select("id");
  throwFor(error, ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Moves a Duty type one place up or down; at an end of the list nothing changes. */
export async function moveDutyType(supabase: Supabase, id: number, up: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc("move_duty_type", { p_id: idArg(id), p_up: up });
  throwFor(error, { "22023": "errors.invalidSelection" });
  return Boolean(data);
}

/** Retires a Duty type or brings it back, returning cleared active/draft assignment counts. */
export async function retireDutyType(
  supabase: Supabase,
  id: number,
  retired: boolean,
): Promise<RetireDutyTypeResult> {
  const { data, error } = await supabase.rpc("retire_duty_type", { p_id: idArg(id), p_retired: retired });
  throwFor(error, { "22023": "errors.invalidSelection" });
  const result = (data ?? {}) as { active_cleared?: unknown; draft_cleared?: unknown };
  return {
    activeCleared: Number(result.active_cleared ?? 0),
    draftCleared: Number(result.draft_cleared ?? 0),
  };
}

/** Deletes a Duty type that no Duty plan references; referenced ones can only be retired. */
export async function deleteDutyType(supabase: Supabase, id: number): Promise<void> {
  const { data, error } = await supabase.from("duty_types").delete().eq("id", idArg(id)).select("id");
  throwFor(error, ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}
