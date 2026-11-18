"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { UserError, check, idField, optStr, runAction, type ActionState } from "@/lib/action";
import { MAX_REASON_LENGTH } from "@/lib/uni-plan-submission";

/** Throws the user-facing error for a submission someone else has decided (or withdrawn) meanwhile. */
function checkDecision(error: { message: string; code?: string } | null) {
  if (error?.code === "P0002") throw new UserError("errors.submissionNotPending");
  check({ data: null, error });
}

/** Confirms a pending submission: the student's Uni plan becomes exactly the submitted entries. */
export async function confirmSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const { error } = await supabase.rpc("confirm_uni_plan_submission", { p_id: idField(form, "id") });
    checkDecision(error);
    refresh();
  });
}

/** Rejects a pending submission, with an optional reason the student sees. */
export async function rejectSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const reason = optStr(form, "reason");
    if (reason && reason.length > MAX_REASON_LENGTH) throw new UserError("errors.reasonTooLong", { max: MAX_REASON_LENGTH });
    const { error } = await supabase.rpc("reject_uni_plan_submission", {
      p_id: idField(form, "id"),
      ...(reason ? { p_reason: reason } : {}),
    });
    checkDecision(error);
    refresh();
  });
}
