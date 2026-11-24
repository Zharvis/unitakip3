"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { idField, optStr, runAction, type ActionState } from "@/lib/action";
import * as submissions from "@/modules/schedules/uni-plan-submission";

/** Confirms a pending submission: the student's Uni plan becomes exactly the submitted entries. */
export async function confirmSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await submissions.confirm(supabase, idField(form, "id"));
    refresh();
  });
}

/** Rejects a pending submission, with an optional reason the student sees. */
export async function rejectSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await submissions.reject(supabase, idField(form, "id"), optStr(form, "reason"));
    refresh();
  });
}
