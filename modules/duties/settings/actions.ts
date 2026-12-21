"use server";

// The Settings actions for Duties' Duty areas and Duty types catalog. Each checks the admin role
// itself: the page showing the form is no guarantee of who calls the action.
import { refresh } from "next/cache";
import { requireFacilityAdmin } from "@/lib/auth";
import { idField, runAction, str, type ActionState } from "@/lib/action";
import * as catalog from "../duty-types";
import { toDutyKind } from "../duty-types-validation";

const up = (form: FormData) => str(form, "direction") === "up";
const retired = (form: FormData) => str(form, "retired") === "true";
const dutyAreaInput = (form: FormData) => ({
  name: String(form.get("name") ?? ""),
});
const dutyTypeInput = (form: FormData) => ({
  name: String(form.get("name") ?? ""),
  code: String(form.get("code") ?? ""),
  description: String(form.get("description") ?? ""),
  kind: toDutyKind(str(form, "kind")),
  areaId: form.get("areaId") ? idField(form, "areaId") : undefined,
});

function admin(run: (supabase: Awaited<ReturnType<typeof requireFacilityAdmin>>["supabase"]) => Promise<unknown>) {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await run(supabase);
    refresh();
  });
}

export async function addDutyArea(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.addDutyArea(s, dutyAreaInput(form)));
}

export async function renameDutyArea(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.renameDutyArea(s, idField(form, "id"), dutyAreaInput(form)));
}

export async function moveDutyArea(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.moveDutyArea(s, idField(form, "id"), up(form)));
}

export async function deleteDutyArea(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => catalog.deleteDutyArea(s, idField(form, "id")));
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
