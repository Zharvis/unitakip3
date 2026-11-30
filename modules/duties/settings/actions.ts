"use server";

// The Settings actions for Duties' Duty types catalog. Each checks the admin role itself: the
// page showing the form is no guarantee of who calls the action.
import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { idField, runAction, str, type ActionState } from "@/lib/action";
import * as catalog from "../duty-types";

const up = (form: FormData) => str(form, "direction") === "up";
const retired = (form: FormData) => str(form, "retired") === "true";
const dutyTypeInput = (form: FormData) => ({
  name: String(form.get("name") ?? ""),
  code: String(form.get("code") ?? ""),
  description: String(form.get("description") ?? ""),
});

function admin(run: (supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"]) => Promise<unknown>) {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await run(supabase);
    refresh();
  });
}

export async function addDutyType(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.addDutyType(s, dutyTypeInput(form)));
}

export async function updateDutyType(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.updateDutyType(s, idField(form, "id"), dutyTypeInput(form)));
}

export async function moveDutyType(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.moveDutyType(s, idField(form, "id"), up(form)));
}

export async function retireDutyType(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.retireDutyType(s, idField(form, "id"), retired(form)));
}

export async function deleteDutyType(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.deleteDutyType(s, idField(form, "id")));
}
