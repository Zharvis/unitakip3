"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth";
import { idField, runAction, str, type ActionState } from "@/lib/action";
import * as submissions from "@/modules/schedules/uni-plan-submission";

/** Submits the student's proposed Uni plan (the `entries` JSON from the editor); Staff are notified. */
export async function submitUniPlan(_p: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const { supabase } = await requireStudent();
    await submissions.submit(supabase, str(form, "entries"));
  });
  if (res?.error) return res;
  redirect("/me/week/uni-plan");
}

/** Withdraws the student's own pending submission. */
export async function withdrawUniPlanSubmission(_p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    await submissions.withdraw(supabase, idField(form, "id"));
    refresh();
  });
}
