"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth";
import { UserError, check, idField, runAction, str, type ActionState } from "@/lib/action";
import { planEntriesFromJson } from "@/lib/plan-entry";
import { MAX_SUBMISSION_ENTRIES } from "@/lib/uni-plan-submission";

/**
 * Submits the student's proposed Uni plan (the `entries` JSON from the editor). A pending
 * submission is replaced; the Uni plan itself changes only when staff confirm.
 */
export async function submitUniPlan(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStudent();
    const entries = planEntriesFromJson(str(form, "entries"), { max: MAX_SUBMISSION_ENTRIES });
    const { error } = await supabase.rpc("submit_uni_plan", { p_entries: entries });
    // The entries were validated above; a failed check or cast means a hand-made request.
    if (error && ["23502", "23514", "22007", "22008"].includes(error.code)) throw new UserError("errors.invalidPlan");
    check({ data: null, error });
  });
  if (res?.error) return res;
  redirect("/my-week");
}

/** Withdraws the student's own pending submission. */
export async function withdrawUniPlanSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    const { error } = await supabase.rpc("withdraw_uni_plan_submission", { p_id: idField(form, "id") });
    if (error?.code === "P0002") throw new UserError("errors.noPendingSubmission");
    check({ data: null, error });
    refresh();
  });
}
