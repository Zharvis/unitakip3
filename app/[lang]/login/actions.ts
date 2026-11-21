"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { str, type ActionState } from "@/lib/action";
import { isLocalSupabase } from "@/lib/dev-auth";
import { publicOrigin } from "@/lib/origin";

/**
 * Starts the Google OAuth flow. Supabase stores the PKCE code verifier in a cookie and returns
 * Google's consent URL; Google then sends the user back to /login/callback (see ./callback/route.ts).
 * That callback URL must be listed under Authentication -> URL Configuration -> Redirect URLs.
 */
export async function signInWithGoogle(): Promise<ActionState> {
  const supabase = createClient(await cookies());
  const origin = await publicOrigin();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/login/callback` },
  });
  if (error || !data.url) return { error: error ? { text: error.message } : { key: "errors.generic" } };
  redirect(data.url);
}

/**
 * Dev only: emails a magic link for any address (a seeded dev login from supabase/seed.sql, or a
 * new one, which starts as `pending`). Works only against the local stack, where the email lands
 * in Mailpit; the link then goes through the same /login/callback as Google.
 */
export async function signInWithEmailDev(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!isLocalSupabase()) return { error: { key: "errors.forbidden" } };
  const email = str(form, "email");
  if (!email) return { error: { key: "login.dev.missingEmail" } };
  const supabase = createClient(await cookies());
  const origin = await publicOrigin();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/login/callback` },
  });
  if (error) return { error: { text: error.message } };
  return { ok: true, notice: { key: "login.dev.sent", values: { email } } };
}

export async function signOut() {
  const supabase = createClient(await cookies());
  await supabase.auth.signOut();
  redirect("/login");
}
