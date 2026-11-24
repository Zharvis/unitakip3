import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { Constants } from "@/lib/database.types";
import { UserError } from "@/lib/action";
import { type Role, hasAppAccess, homePath, linkedStudentId } from "@/lib/access";
import type { Supabase } from "@/lib/supabase";

export type { Role };

/** Every role, in the order the admin console lists them. */
export const ROLES = Constants.public.Enums.app_role;

export function isRole(value: unknown): value is Role {
  return (ROLES as readonly unknown[]).includes(value);
}

export type User = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  /** The linked, active Student of a Student account (`current_student_id()`); null otherwise. */
  studentId: number | null;
};

/**
 * Supabase client bound to the current request's session (RLS applies). One client per request:
 * the layout, the page and any module share it, so memoised reads (lib/data.ts) share too.
 * `cache()` memoises only within a render; a Server Action gets a fresh client per call, which
 * can still write the refreshed auth cookies.
 *
 * `connection()` defers everything below to request time. Without it, Next's
 * runtime prefetch (where cookies are available but the clock is not) fails,
 * because supabase-js checks the session expiry with `Date.now()`.
 */
export const getSupabase = cache(async () => {
  await connection();
  return createClient(await cookies());
});

/** Returns the signed-in user with any role (including `pending`), or redirects to /login. */
export async function requireUser() {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");

  // RLS lets every user read their own profile, whatever the role.
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role")
    .eq("id", claims.sub)
    .maybeSingle();
  if (!profile) redirect("/login?error=no-profile");

  const studentId = await linkedStudentId(supabase, profile.role);

  const user: User = {
    id: claims.sub,
    email: (claims.email as string | undefined) ?? "",
    fullName: profile.full_name,
    role: profile.role,
    studentId,
  };
  return { supabase, user };
}

/**
 * Sends a signed-in user away from a shell that isn't theirs: to the waiting room without access,
 * else to "/", which the proxy turns into their landing page (the Core can't name it: the registry
 * picks it, see landingPath).
 */
function leaveShell(user: User): never {
  const home = homePath(user);
  redirect(home === "/waiting" ? home : "/");
}

/**
 * Returns the signed-in staff member (role `staff` or `admin`). Signed-out users go to /login,
 * Student accounts to their landing page, and everyone else without app access to the waiting room.
 * Call this at the top of every page and Server Action (inside a Suspense boundary for pages).
 */
export async function requireStaff() {
  const { supabase, user } = await requireUser();
  if (!hasAppAccess(user.role)) leaveShell(user);
  return { supabase, staff: user };
}

/**
 * Returns the signed-in Student account and its Student id. Staff go to their landing page; unlinked
 * student-role users, those whose Student is inactive, and pending users go to the waiting room.
 */
export async function requireStudent() {
  const { supabase, user } = await requireUser();
  if (user.studentId === null) leaveShell(user);
  return { supabase, user, studentId: user.studentId };
}

/** Like requireStaff, but also requires the admin role. Throws for other staff. */
export async function requireAdmin() {
  const ctx = await requireStaff();
  if (ctx.staff.role !== "admin") throw new UserError("errors.adminOnly");
  return ctx;
}

/**
 * Returns any signed-in User with active app access (staff/admin or student with an active linked
 * Student). Throws `errors.forbidden` for pending, unlinked, or inactive-Student accounts.
 */
export async function requireActiveUser() {
  const ctx = await requireUser();
  if (!hasAppAccess(ctx.user.role) && ctx.user.studentId === null) {
    throw new UserError("errors.forbidden");
  }
  return ctx;
}

export type ViewerAccessResult =
  | { status: "ok"; supabase: Supabase; user: User }
  | { status: "unauthenticated" }
  | { status: "forbidden" };

/**
 * Checks whether `supabase` belongs to an active Staff member or an active Student account,
 * without redirecting. Used by JSON Route Handlers to return 401/403 cleanly.
 */
export async function resolveActiveViewer(supabase: Supabase): Promise<ViewerAccessResult> {
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) return { status: "unauthenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role")
    .eq("id", claims.sub)
    .maybeSingle();
  if (!profile) return { status: "forbidden" };

  const studentId = await linkedStudentId(supabase, profile.role);
  const user: User = {
    id: claims.sub,
    email: (claims.email as string | undefined) ?? "",
    fullName: profile.full_name,
    role: profile.role,
    studentId,
  };

  if (!hasAppAccess(user.role) && user.studentId === null) {
    return { status: "forbidden" };
  }
  return { status: "ok", supabase, user };
}

/** Non-redirecting active-access check bound to the current request's session cookies. */
export async function getActiveViewer(): Promise<ViewerAccessResult> {
  return resolveActiveViewer(await getSupabase());
}
