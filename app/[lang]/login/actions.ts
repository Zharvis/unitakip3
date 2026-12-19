"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { reportError, str, type ActionState } from "@/lib/action";
import { devLoginCredentials, isLocalSupabase } from "@/lib/dev-auth";
import { publicOrigin } from "@/lib/origin";
import { readLandingInput } from "@/lib/access";
import { deletePushSubscription } from "@/lib/notifications-server";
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
  if (error || !data.url) {
    reportError(error ?? new Error("Supabase returned no OAuth URL"));
    return { error: { key: "errors.generic" } };
  }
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

  const landing = await readLandingInput(supabase, data.user.id);
  if (!landing) redirect("/login?error=no-profile");
  redirect(landingPath(landing));
}

export async function signOut(pushEndpoint?: string): Promise<ActionState> {
  const supabase = createClient(await cookies());
  if (typeof pushEndpoint === "string") {
    // Best-effort cleanup of this device's push subscription so a shared device stops receiving
    // pushes for the signed-out account. Never block sign-out if cleanup fails.
    await deletePushSubscription(supabase, pushEndpoint).catch(() => undefined);
  }
  // Only this device's session: Supabase's default ("global") would also sign the User out of
  // every other device, including an installed app that can't easily sign back in.
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
