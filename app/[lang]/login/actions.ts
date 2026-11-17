"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import type { ActionState } from "@/lib/action";

/**
 * Starts the Google OAuth flow. Supabase stores the PKCE code verifier in a cookie and returns
 * Google's consent URL; Google then sends the user back to /login/callback (see ./callback/route.ts).
 * That callback URL must be listed under Authentication -> URL Configuration -> Redirect URLs.
 */
export async function signInWithGoogle(): Promise<ActionState> {
  const supabase = createClient(await cookies());
  const origin = await requestOrigin();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/login/callback` },
  });
  if (error || !data.url) return { error: error ? { text: error.message } : { key: "errors.generic" } };
  redirect(data.url);
}

export async function signOut() {
  const supabase = createClient(await cookies());
  await supabase.auth.signOut();
  redirect("/login");
}

/** The origin the browser used to reach the app (works behind a proxy as well as locally). */
async function requestOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
