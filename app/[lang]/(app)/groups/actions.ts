"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, check, idArg, idField, optStr, runAction, str, throwFor, type ActionState } from "@/lib/action";
import { parsePlanEntries, parsePlanEntry, type PlanEntry } from "@/lib/plan-entry";
import { KIND, isGroupKind, type GroupKind } from "@/lib/group-kind";
import * as membership from "@/lib/membership";

// Shared by the Group and Club pages: the page binds the kind it shows. The kind comes from the
// client, so it is checked again here.
function kindArg(kind: unknown): GroupKind {
  if (!isGroupKind(kind)) throw new Error("Invalid kind");
  return kind;
}

export async function createGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  kind = kindArg(kind);
  let id = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    const { data } = check(
      await supabase
        .from("groups")
        .insert({ kind, name: str(form, "name"), color: optStr(form, "color"), description: optStr(form, "description") })
        .select("id")
        .single(),
    );
    id = data.id;
  });
  if (res?.error) return res;
  redirect(`${KIND[kind].path}/${id}`);
}

export async function updateGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  kind = kindArg(kind);
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    const { data } = check(
      await supabase
        .from("groups")
        .update({ name: str(form, "name"), color: optStr(form, "color"), description: optStr(form, "description") })
        .eq("id", idField(form, "id"))
        .eq("kind", kind)
        .select("id"),
    );
    // No row: the id is unknown or of the other kind (a Club through the Group page, or the other way round).
    if (data.length === 0) throw new UserError(KIND[kind].invalid);
    refresh();
  });
}

export async function deleteGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  kind = kindArg(kind);
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    const { data } = check(await supabase.from("groups").delete().eq("id", idField(form, "id")).eq("kind", kind).select("id"));
    if (data.length === 0) throw new UserError(KIND[kind].invalid);
  });
  if (res?.error) return res;
  redirect(KIND[kind].path);
}

export async function addMember(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    if (!str(form, "student_id")) throw new UserError("errors.pickStudent");
    const studentId = idField(form, "student_id");
    const groupId = idField(form, "group_id");
    const { data: group } = check(await supabase.from("groups").select("id, kind").eq("id", groupId).single());
    // Joining a Group moves the student out of their old one.
    await membership.join(supabase, group, [studentId]);
    refresh();
  });
}

export async function removeMember(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await membership.leave(supabase, idField(form, "group_id"), [idField(form, "student_id")]);
    refresh();
  });
}

// Called by PlanEditor with typed arguments (the owner bound on the page). Arguments come from the
// client, so they are validated again here. Group and Club plans share these: both are rows of
// group_schedule_entries.

export async function addGroupEntries(
  groupId: number,
  seasonId: number,
  entries: PlanEntry[],
  locationId: number | null,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const owner = { group_id: idArg(groupId), season_id: idArg(seasonId), location_id: idArg(locationId) };
    entries = parsePlanEntries(entries, { max: 7 });
    check(await supabase.from("group_schedule_entries").insert(entries.map((e) => ({ ...owner, ...e }))));
    refresh();
  });
}

export async function updateGroupEntry(id: number, entry: PlanEntry, locationId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(
      await supabase
        .from("group_schedule_entries")
        .update({ ...parsePlanEntry(entry), location_id: idArg(locationId) })
        .eq("id", idArg(id)),
    );
    refresh();
  });
}

export async function deleteGroupEntry(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    check(await supabase.from("group_schedule_entries").delete().eq("id", idArg(id)));
    refresh();
  });
}

/**
 * Fills the empty plan of a Group or Club for `toSeason` with a copy of its plan in the Season
 * picked in the form (`from_season`). All or nothing; the database refuses a target that already
 * has entries and the same Season as source and target (see copy_group_plan).
 */
export async function copyGroupPlan(groupId: number, toSeason: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const { error } = await supabase.rpc("copy_group_plan", {
      p_group: idArg(groupId),
      p_from: idField(form, "from_season"),
      p_to: idArg(toSeason),
    });
    throwFor(error, { "55000": "errors.planNotEmpty", "22023": "errors.sameSeason", "23503": "errors.invalidSelection" });
    refresh();
  });
}
