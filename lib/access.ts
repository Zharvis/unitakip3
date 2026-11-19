import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { check } from "@/lib/action";

/** Pages under these prefixes are public: sign-in (with its OAuth callback) and the legal pages. */
const publicPrefixes = ["/login", "/privacy", "/terms"];

/**
 * Which pages signed-out visitors may open. The landing page matches "/" exactly: as a prefix,
 * "/" would make every page public.
 */
export function isPublicPath(pathname: string) {
  return pathname === "/" || publicPrefixes.some((p) => pathname.startsWith(p));
}

export type Role = Database["public"]["Enums"]["app_role"];

/** Roles that may use the staff app. `pending` waits for approval; students get My week instead. */
export function hasAppAccess(role: Role) {
  return role === "staff" || role === "admin";
}

/**
 * Where a user belongs: staff on the board, Student accounts (`studentId` is their linked, active
 * Student) on My week, everyone else in the waiting room.
 */
export function homePath(user: { role: Role; studentId: number | null }) {
  if (hasAppAccess(user.role)) return "/board";
  if (user.studentId !== null) return "/my-week";
  return "/waiting";
}

/**
 * The linked, active Student of a `student`-role user (`current_student_id()`), else null:
 * unlinked accounts and those whose Student is inactive get null too.
 */
export async function linkedStudentId(supabase: SupabaseClient<Database>, role: Role) {
  if (role !== "student") return null;
  return check(await supabase.rpc("current_student_id")).data ?? null;
}
