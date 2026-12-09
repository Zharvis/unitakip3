// Onboarding (see docs/CONTEXT.md, "Onboarding"): the welcome dialog an approved User sees once.
//
//   import * as onboarding from "@/lib/onboarding";
//   if (await onboarding.needsOnboarding(supabase)) …
//
// Every function takes the caller's Supabase client and acts on the signed-in User's own row.
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";

/** Whether the signed-in User has been approved and not yet finished the onboarding dialog. */
export async function needsOnboarding(supabase: Supabase): Promise<boolean> {
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) return false;
  const { data } = await supabase
    .from("profiles")
    .select("role, onboarded_at")
    .eq("id", auth.claims.sub)
    .single()
    .then(check);
  return data.role !== "pending" && data.onboarded_at === null;
}

/** Marks the signed-in User as onboarded, so the dialog never shows again. */
export async function finishOnboarding(supabase: Supabase): Promise<void> {
  const { error } = await supabase.rpc("finish_onboarding");
  if (error) throw error;
}
