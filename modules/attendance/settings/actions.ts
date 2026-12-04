"use server";

// The Settings actions for Attendance's Roll call titles and marks and its Rate band levels. Each
// checks the admin role itself: the page showing the form is no guarantee of who calls the action.
import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { idField, runAction, str, type ActionState } from "@/lib/action";
import * as lists from "../lists";

const up = (form: FormData) => str(form, "direction") === "up";
const retired = (form: FormData) => str(form, "retired") === "true";
const mark = (form: FormData) => ({ name: str(form, "name"), color: str(form, "color"), code: str(form, "code") });

function admin(run: (supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"]) => Promise<unknown>) {
  return runAction(async () => {
    const { supabase } = await requireAdmin();
    await run(supabase);
    refresh();
  });
}

export async function addTitle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.addTitle(s, str(form, "name")));
}

export async function renameTitle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.renameTitle(s, idField(form, "id"), str(form, "name")));
}

export async function moveTitle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.moveTitle(s, idField(form, "id"), up(form)));
}

export async function retireTitle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.retireTitle(s, idField(form, "id"), retired(form)));
}

export async function deleteTitle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.deleteTitle(s, idField(form, "id")));
}

export async function addMark(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.addMark(s, mark(form)));
}

/** A submitted Mark weight: empty is Not counted; anything but a number fails as an invalid weight. */
const weight = (form: FormData) => (str(form, "weight") === "" ? null : Number(str(form, "weight")));

/**
 * Saves a mark's name, colour and code, then its Mark weight (unless the editor sends none, as
 * for present and absent) and its Mark links (the editor's checked Locations).
 */
export async function updateMark(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin(async (s) => {
    const id = idField(form, "id");
    await lists.updateMark(s, id, mark(form));
    if (form.has("weight")) await lists.setMarkWeight(s, id, weight(form));
    if (form.has("links")) await lists.setMarkLocations(s, id, form.getAll("location").map(Number));
  });
}

export async function moveMark(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.moveMark(s, idField(form, "id"), up(form)));
}

export async function retireMark(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.retireMark(s, idField(form, "id"), retired(form)));
}

export async function deleteMark(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.deleteMark(s, idField(form, "id")));
}

/** Saves the Rate band levels: `lower` (yellow from) and `upper` (green from). */
export async function setRateLevels(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => lists.setRateLevels(s, { lower: Number(str(form, "lower")), upper: Number(str(form, "upper")) }));
}
