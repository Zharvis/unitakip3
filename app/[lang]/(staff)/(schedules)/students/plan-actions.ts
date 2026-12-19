"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { idField, runAction, str, type ActionState } from "@/lib/action";
import type { PlanEntry, PlanEntryChange } from "@/modules/schedules/plan-entry";
import * as uniPlan from "@/modules/schedules/uni-plan";

// Schedules' actions on a Student's Uni plan (entries are always at the Uni location), pausing and
// Travel time. The Core actions on the Student itself (create, edit, delete, memberships) are in
// ./actions.

export async function setOutsidePaused(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.setOutsidePaused(supabase, idField(form, "id"), form.get("paused") === "true");
    refresh();
  });
}

/** Sets the Student's Travel time from the `travel_minutes` field; empty clears it. */
export async function setTravelTime(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const raw = str(form, "travel_minutes");
    // Anything but whole digits goes through as text, for the module to reject.
    const minutes = raw === "" ? null : /^\d+$/.test(raw) ? Number(raw) : raw;
    await uniPlan.setTravelTime(supabase, idField(form, "id"), minutes);
    refresh();
  });
}

// Called by PlanEditor with typed arguments (the owner bound on the page). Arguments come from the
// client: the Uni plan module checks them.

export async function addPlanEntries(studentId: number, entries: PlanEntry[]): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.add(supabase, studentId, entries);
    refresh();
  });
}

export async function updatePlanEntry(id: number, entry: PlanEntry): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.update(supabase, id, entry);
    refresh();
  });
}

export async function updatePlanEntries(ids: number[], change: PlanEntryChange): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.updateEach(supabase, ids, change);
    refresh();
  });
}

export async function deletePlanEntries(ids: number[]): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.remove(supabase, ids);
    refresh();
  });
}

export async function clearPlan(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await uniPlan.clear(supabase, idField(form, "student_id"));
    refresh();
  });
}
