"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { str, type ActionState } from "@/lib/action";
import { devLoginCredentials, isLocalSupabase } from "@/lib/dev-auth";
import { publicOrigin } from "@/lib/origin";
import { linkedStudentId } from "@/lib/access";
import { landingPath } from "@/modules/registry";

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
 * Dev only: signs in the seeded dev login picked from the dropdown (lib/dev-auth.ts,
 * supabase/seed.sql). Works only against the local stack. On success the session cookie is set and
 * the user goes home, like after the OAuth callback.
 */
export async function signInWithPasswordDev(_prev: ActionState, form: FormData): Promise<ActionState> {
  if (!isLocalSupabase()) return { error: { key: "errors.forbidden" } };
  const credentials = devLoginCredentials(str(form, "login"));
  if (!credentials) return { error: { key: "login.dev.missing" } };
  const supabase = createClient(await cookies());
  const { data, error } = await supabase.auth.signInWithPassword(credentials);
  if (error) return { error: { key: "login.dev.invalid" } };

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  if (!profile) redirect("/login?error=no-profile");
  const studentId = await linkedStudentId(supabase, profile.role);
  redirect(landingPath({ role: profile.role, studentId }));
}

export async function signOut() {
  const supabase = createClient(await cookies());
  await supabase.auth.signOut();
  redirect("/login");
}
