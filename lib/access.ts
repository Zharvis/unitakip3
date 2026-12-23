import type { SupabaseClient } from "@supabase/supabase-js";
import { Constants, type Database } from "@/lib/database.types";
import { ADMINISTRATION_HREF, administrationCategoryHref, type Grant, type Shell } from "@/lib/module-manifest";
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

/** Every role, in the order the admin console lists them. */
export const ROLES = Constants.public.Enums.app_role;

export function isRole(value: unknown): value is Role {
  return (ROLES as readonly unknown[]).includes(value);
}

/** Roles that may use the staff app. `pending` waits for approval; students get their Home instead; `system_admin` uses `/system`. */
export function hasAppAccess(role: Role) {
  return role === "staff" || role === "facility_admin";
}

/** True when `role` holds Facility admin privileges (`facility_admin`). */
export function isFacilityAdminRole(role: Role) {
  return role === "facility_admin";
}

/** What decides where a User belongs (see shellOf). */
export type LandingInput = {
  role: Role;
  studentId: number | null;
  facilityActive: boolean;
  /** The ids of the Modules a Guest has Module access to; empty for every other role. */
  moduleAccess: readonly string[];
};

/**
 * The Facility shell a User may use: staff's, a linked Student account's, or that of a Guest with
 * access to any Module, each only in an active Facility. Null for everyone else (the waiting room,
 * or `/system` for a System admin).
 */
export function shellOf(user: LandingInput): Shell | null {
  if (!user.facilityActive) return null;
  if (hasAppAccess(user.role)) return "staff";
  if (user.studentId !== null) return "student";
  if (user.role === "guest" && user.moduleAccess.length > 0) return "guest";
  return null;
}

/**
 * Where a user belongs: System admins on `/system`, whoever has a shell (shellOf) at its root, and
 * everyone else in the waiting room (`/waiting`). A Guest's root, `/guest`, is no page: the registry
 * turns it into their first Module's (landingPath).
 */
export function homePath(user: LandingInput) {
  if (user.role === "system_admin") return "/system";
  const shell = shellOf(user);
  return shell === null ? "/waiting" : ({ staff: "/home", student: "/me", guest: "/guest" } as const)[shell];
}

/**
 * Reads a signed-in User's landing target input from `profiles` and `facilities`.
 * Returns null when the profile row does not exist yet.
 */
export async function readLandingInput(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<LandingInput | null> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, facilities(is_active)")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) return null;
  const [studentId, moduleAccess] = await Promise.all([
    linkedStudentId(supabase, profile.role),
    guestModuleAccess(supabase, profile.role, userId),
  ]);
  return {
    role: profile.role,
    studentId,
    moduleAccess,
    facilityActive: profile.facilities?.is_active ?? false,
  };
}

// Legacy-URL redirects, kept for old links: My week (a Schedules page) once lived at `/my-week`,
// the admin console and the notification settings at the URLs in MOVED_EXACT, and Settings' categories under `/settings/<category>`. The Core names
// these URLs only so bookmarks and Home Screen shortcuts from before the move keep working;
// nothing links to them any more. Don't add Module URLs here otherwise.

/** My week's old home: every page under it moved to the same path under `/me/week`. */
const OLD_MY_WEEK = "/my-week";

/** Pages that moved to one new place, by their exact old path (a `#` suffix is a fragment on the new page). */
const MOVED_EXACT: Record<string, string> = {
  "/admin": administrationCategoryHref("users"),
  "/inbox/settings": "/settings#notifications",
  "/me/inbox/settings": "/settings#notifications",
};

/**
 * Where a page that moved now lives (without a locale prefix), or null if `pathname` didn't move:
 * `/my-week/*` is `/me/week/*`, `/settings/<category>` is `/administration/<category>` (`/settings` itself is now every User's own
 * page), the notification settings are Settings' Notifications section, and the admin console moved into Administration (the `MOVED_EXACT` table; a
 * `#fragment` in the result is for the new page). The proxy redirects there permanently, keeping
 * the query string (see movedUrl), so old bookmarks and Home Screen shortcuts keep working.
 */
export function movedPath(pathname: string): string | null {
  if (Object.hasOwn(MOVED_EXACT, pathname)) return MOVED_EXACT[pathname];
  if (pathname.startsWith("/settings/")) return `${ADMINISTRATION_HREF}${pathname.slice("/settings".length)}`;
  if (pathname !== OLD_MY_WEEK && !pathname.startsWith(`${OLD_MY_WEEK}/`)) return null;
  return `/me/week${pathname.slice(OLD_MY_WEEK.length)}`;
}

/** The moved page's new URL for a request (`pathname` and `search` as the URL has them), query string kept; null if it didn't move. */
export function movedUrl(pathname: string, search: string): string | null {
  const moved = movedPath(pathname);
  if (moved === null) return null;
  const [path, fragment] = moved.split("#");
  return `${path}${search}${fragment === undefined ? "" : `#${fragment}`}`;
}

/**
 * Whether a User can take Roll calls: staff, or a Student account whose Roll call taker grant is
 * in effect (`rollCallTaker`, ADR 0008). The database checks the same (`can_take_roll_calls()`).
 */
export function canTakeRollCalls(user: { role: Role; rollCallTaker: boolean }) {
  return hasAppAccess(user.role) || user.rollCallTaker;
}

/** The grants a User holds, which add sections to their shell (see GuideSection.grant). */
export function grantsOf(user: { rollCallTaker: boolean }): Grant[] {
  return user.rollCallTaker ? ["rollCallTaker"] : [];
}

/**
 * The linked, active Student of a `student`-role user (`current_student_id()`), else null:
 * unlinked accounts and those whose Student is inactive get null too.
 */
export async function linkedStudentId(supabase: SupabaseClient<Database>, role: Role) {
  if (role !== "student") return null;
  return check(await supabase.rpc("current_student_id")).data ?? null;
}

/**
 * Whether a `student`-role user holds Roll call taker and it is in effect (`is_roll_call_taker()`):
 * only while they are linked to an active Student (ADR 0008). Always false for other roles.
 */
export async function isRollCallTaker(supabase: SupabaseClient<Database>, role: Role) {
  if (role !== "student") return false;
  return check(await supabase.rpc("is_roll_call_taker")).data === true;
}

/**
 * The ids of the Modules a Guest has Module access to (ADR 0021), sorted by id; empty for other
 * roles, and in an inactive Facility, where the database shows them none.
 */
export async function guestModuleAccess(supabase: SupabaseClient<Database>, role: Role, userId: string): Promise<string[]> {
  if (role !== "guest") return [];
  const { data } = check(await supabase.from("module_access").select("module_id").eq("user_id", userId).order("module_id"));
  return data.map((row) => row.module_id);
}
