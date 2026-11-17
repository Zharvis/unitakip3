import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";
import type { Database } from "@/lib/database.types";
import { UserError } from "@/lib/action";

export type Role = Database["public"]["Enums"]["app_role"];

export type Staff = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
};

/**
 * Supabase client bound to the current request's session (RLS applies).
 *
 * `connection()` defers everything below to request time. Without it, Next's
 * runtime prefetch (where cookies are available but the clock is not) fails,
 * because supabase-js checks the session expiry with `Date.now()`.
 */
export async function getSupabase() {
  await connection();
  return createClient(await cookies());
}

/**
 * Returns the signed-in staff member, or redirects to /login.
 * Call this at the top of every page and Server Action (inside a Suspense boundary for pages).
 */
export async function requireStaff() {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role")
    .eq("id", claims.sub)
    .maybeSingle();
  if (!profile) redirect("/login?error=no-profile");

  const staff: Staff = {
    id: claims.sub,
    email: (claims.email as string | undefined) ?? "",
    fullName: profile.full_name,
    role: profile.role,
  };
  return { supabase, staff };
}

/** Like requireStaff, but also requires the admin role. Throws for teachers. */
export async function requireAdmin() {
  const ctx = await requireStaff();
  if (ctx.staff.role !== "admin") throw new UserError("errors.adminOnly");
  return ctx;
}
