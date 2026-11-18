import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/utils/supabase/server";
import { Constants, type Database } from "@/lib/database.types";
import { UserError, check } from "@/lib/action";

export type Role = Database["public"]["Enums"]["app_role"];

/** Every role, in the order the admin console lists them. */
export const ROLES = Constants.public.Enums.app_role;

export function isRole(value: unknown): value is Role {
  return (ROLES as readonly unknown[]).includes(value);
}

/** Roles that may use the staff app. `pending` waits for approval; students get My week instead. */
export function hasAppAccess(role: Role) {
  return role === "staff" || role === "admin";
}

export type User = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  /** The linked, active Student of a Student account (`current_student_id()`); null otherwise. */
  studentId: number | null;
};

/** Where a user belongs: staff on the board, Student accounts on My week, everyone else waits. */
export function homePath(user: Pick<User, "role" | "studentId">) {
  if (hasAppAccess(user.role)) return "/";
  if (user.studentId !== null) return "/my-week";
  return "/waiting";
}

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
 * The linked, active Student of a `student`-role user (`current_student_id()`), else null:
 * unlinked accounts and those whose Student is inactive get null too.
 */
export async function linkedStudentId(supabase: SupabaseClient<Database>, role: Role) {
  if (role !== "student") return null;
  return check(await supabase.rpc("current_student_id")).data ?? null;
}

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
 * Returns the signed-in staff member (role `staff` or `admin`). Signed-out users go to /login,
 * Student accounts to My week, and everyone else without app access to the waiting room.
 * Call this at the top of every page and Server Action (inside a Suspense boundary for pages).
 */
export async function requireStaff() {
  const { supabase, user } = await requireUser();
  if (!hasAppAccess(user.role)) redirect(homePath(user));
  return { supabase, staff: user };
}

/**
 * Returns the signed-in Student account and its Student id. Staff go to the board; unlinked
 * student-role users, those whose Student is inactive, and pending users go to the waiting room.
 */
export async function requireStudent() {
  const { supabase, user } = await requireUser();
  if (user.studentId === null) redirect(homePath(user));
  return { supabase, user, studentId: user.studentId };
}

/** Like requireStaff, but also requires the admin role. Throws for other staff. */
export async function requireAdmin() {
  const ctx = await requireStaff();
  if (ctx.staff.role !== "admin") throw new UserError("errors.adminOnly");
  return ctx;
}
