"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { idField, optStr, runAction, type ActionState } from "@/lib/action";
import { notifySubmissionConfirmed, notifySubmissionRejected } from "@/modules/schedules/notifications";
import * as submissions from "@/modules/schedules/uni-plan-submission";

/** Confirms a pending submission: the student's Uni plan becomes exactly the submitted entries. */
export async function confirmSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const id = idField(form, "id");
    await submissions.confirm(supabase, id);
    await notifySubmissionConfirmed(supabase, id);
    refresh();
  });
}

/** Rejects a pending submission, with an optional reason the student sees. */
export async function rejectSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const id = idField(form, "id");
    const reason = optStr(form, "reason");
    await submissions.reject(supabase, id, reason);
    await notifySubmissionRejected(supabase, id, reason);
    refresh();
  });
}
