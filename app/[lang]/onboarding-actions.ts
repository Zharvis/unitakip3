"use server";

import { refresh, revalidatePath } from "next/cache";
import { runAction, type ActionState } from "@/lib/action";
import { requireActiveUser } from "@/lib/auth";
import { finishOnboarding } from "@/lib/onboarding";

/** The signed-in User finished or skipped the onboarding dialog: never show it again. */
export async function finishOnboardingAction(): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    await finishOnboarding(supabase);
    revalidatePath("/[lang]", "layout");
    refresh();
  });
}
