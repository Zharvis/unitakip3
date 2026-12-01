"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { UserError, idField, optStr, runAction, str, type ActionState } from "@/lib/action";
import type { PlanEntry } from "@/modules/schedules/plan-entry";
import { KIND, type GroupKind } from "@/lib/group-kind";
import * as groupPlan from "@/modules/schedules/group-plan";
import * as groups from "@/lib/groups";

// Shared by the Group and Club pages: the page binds the kind it shows. `lib/groups.ts` checks
// the kind again because it comes from the client.

export async function createGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  let id = 0;
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    id = await groups.create(supabase, kind, {
      name: str(form, "name"),
      color: optStr(form, "color"),
      description: optStr(form, "description"),
    });
  });
  if (res?.error) return res;
  redirect(`${KIND[kind].path}/${id}`);
}

export async function updateGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await groups.update(supabase, kind, idField(form, "id"), {
      name: str(form, "name"),
      color: optStr(form, "color"),
      description: optStr(form, "description"),
    });
    refresh();
  });
}

export async function deleteGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    await groups.remove(supabase, kind, idField(form, "id"));
  });
  if (res?.error) return res;
  redirect(KIND[kind].path);
}

export async function addMember(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    if (!str(form, "student_id")) throw new UserError("errors.pickStudent");
    // Joining a Group moves the student out of their old one.
    await groups.join(supabase, idField(form, "group_id"), [idField(form, "student_id")]);
    refresh();
  });
}

export async function removeMember(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groups.leave(supabase, idField(form, "group_id"), [idField(form, "student_id")]);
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
    await groupPlan.add(supabase, groupId, seasonId, entries, locationId);
    refresh();
  });
}

export async function updateGroupEntry(id: number, entry: PlanEntry, locationId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.update(supabase, id, entry, locationId);
    refresh();
  });
}

export async function deleteGroupEntry(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.remove(supabase, id);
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
    await groupPlan.copy(supabase, groupId, idField(form, "from_season"), toSeason);
    refresh();
  });
}
