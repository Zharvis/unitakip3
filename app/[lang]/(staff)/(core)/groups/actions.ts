"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireFacilityAdmin, requireStaff } from "@/lib/auth";
import { UserError, idField, optStr, runAction, str, type ActionState } from "@/lib/action";
import { KIND, type GroupKind } from "@/lib/group-kind";
import * as groups from "@/lib/groups";

// Shared by the Group and Club pages: the page binds the kind it shows. `lib/groups.ts` checks
// the kind again because it comes from the client.

/** Creates a Group or Club; the admin stays on the list. */
export async function createGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await groups.create(supabase, kind, {
      name: str(form, "name"),
      color: optStr(form, "color"),
      description: optStr(form, "description"),
    });
    refresh();
  });
}

export async function updateGroup(kind: GroupKind, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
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
    const { supabase } = await requireFacilityAdmin();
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

/** Removes a member at once; the toast that follows offers `restoreMember`. */
export async function removeMember(groupId: number, studentId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groups.leave(supabase, groupId, [studentId]);
    refresh();
  });
}

/** Undo after `removeMember`: the student joins the Group or Club again. */
export async function restoreMember(groupId: number, studentId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groups.join(supabase, groupId, [studentId]);
    refresh();
  });
}
