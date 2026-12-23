import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { UserError } from "@/lib/action";
import {
  ROLES,
  type Role,
  canTakeRollCalls,
  guestModuleAccess,
  hasAppAccess,
  homePath,
  isFacilityAdminRole,
  isRole,
  isRollCallTaker,
  linkedStudentId,
  shellOf,
} from "@/lib/access";
import type { Supabase } from "@/lib/supabase";

export { ROLES, isRole, type Role };

export type User = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  /** The User's Facility id (`profiles.facility_id`), or null for `system_admin` / unassigned `pending`. */
  facilityId: number | null;
  /** The User's Facility name, or null when unassigned / `system_admin`. */
  facilityName: string | null;
  /** True only when the User belongs to an active Facility (`facilities.is_active = true`). */
  facilityActive: boolean;
  /** The linked, active Student of a Student account (`current_student_id()`); null otherwise. */
  studentId: number | null;
  /** Holds Roll call taker and it is in effect (`is_roll_call_taker()`, ADR 0008); false for staff. */
  rollCallTaker: boolean;
  /** The ids of the Modules a Guest has Module access to (ADR 0021), sorted by id; empty for every other role. */
  moduleAccess: readonly string[];
};

/**
 * Supabase client bound to the current request's session (RLS applies). One client per request:
 * the layout, the page and any module share it, so reads memoised per client (the viewer below,
 * lib/groups.ts) share too.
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

type LoadedViewer =
  | { status: "unauthenticated" }
  | { status: "no-profile" }
  | { status: "ok"; user: User };

/**
 * Who `supabase` is signed in as: claims, profile and, for student-role users, the linked Student
 * and Roll call taker, for a Guest their Module access. Memoised per client like getSupabase: within a render the layout, the shells
 * and the page all get the request's one client, so its viewer loads once however many require*
 * calls there are (polling pages pay it once per `router.refresh()`, not once per call).
 *
 * Only the loaded data is memoised; the require* wrappers below still decide (and redirect or
 * throw) on every call. A failed load is memoised too: the rest of that render sees the same
 * error instead of retrying, and the next request starts over. Outside a render (Server Actions,
 * Route Handlers, the integration tests) `cache()` does nothing, so each call loads afresh: an
 * action reads the viewer as it is when it runs, and its own re-render after a mutation is a new
 * render with a new client.
 */
const loadViewer = cache(async (supabase: Supabase): Promise<LoadedViewer> => {
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) return { status: "unauthenticated" };

  // RLS lets every user read their own profile and own Facility metadata (excluding join_code).
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role, facility_id, facilities(name, is_active)")
    .eq("id", claims.sub)
    .maybeSingle();
  if (!profile) return { status: "no-profile" };

  const [studentId, rollCallTaker, moduleAccess] = await Promise.all([
    linkedStudentId(supabase, profile.role),
    isRollCallTaker(supabase, profile.role),
    guestModuleAccess(supabase, profile.role, claims.sub),
  ]);
  return {
    status: "ok",
    user: {
      id: claims.sub,
      email: (claims.email as string | undefined) ?? "",
      fullName: profile.full_name,
      role: profile.role,
      facilityId: profile.facility_id,
      facilityName: profile.facilities?.name ?? null,
      facilityActive: profile.facilities?.is_active ?? false,
      studentId,
      rollCallTaker,
      moduleAccess,
    },
  };
});

/** Returns the signed-in user with any role (including `pending`), or redirects to /login. */
export async function requireUser() {
  const supabase = await getSupabase();
  const loaded = await loadViewer(supabase);
  if (loaded.status === "unauthenticated") redirect("/login");
  if (loaded.status === "no-profile") redirect("/login?error=no-profile");
  return { supabase, user: loaded.user };
}

/**
 * Sends a signed-in user away from a shell that isn't theirs: to the waiting room without access,
 * else to "/", which the proxy turns into their landing page (the Core can't name it: the registry
 * picks it, see landingPath).
 */
function leaveShell(user: User): never {
  const home = homePath(user);
  redirect(home === "/waiting" || home === "/system" ? home : "/");
}

/**
 * Returns the signed-in staff member (role `staff` or `facility_admin`). Signed-out users go to /login,
 * Student accounts and Guests to their landing page, and everyone else without app access to the waiting room.
 * Call this at the top of every page and Server Action (inside a Suspense boundary for pages).
 */
export async function requireStaff() {
  const { supabase, user } = await requireUser();
  if (!user.facilityActive || !hasAppAccess(user.role)) leaveShell(user);
  return { supabase, staff: user };
}

/**
 * Returns the signed-in Student account and its Student id. Staff and Guests go to their landing page; unlinked
 * student-role users, those whose Student or Facility is inactive, and pending users go to the waiting room.
 */
export async function requireStudent() {
  const { supabase, user } = await requireUser();
  if (!user.facilityActive || user.studentId === null) leaveShell(user);
  return { supabase, user, studentId: user.studentId };
}

/**
 * Returns the signed-in Guest with access to any Module, in an active Facility: for the Guest shell
 * and its pages that belong to no Module. Staff and Student accounts go to their landing page, a
 * Guest without a Module to the waiting room. A Module's pages and Server Actions use
 * requireGuestModule.
 */
export async function requireGuest() {
  const { supabase, user } = await requireUser();
  if (shellOf(user) !== "guest") leaveShell(user);
  return { supabase, user };
}

/**
 * Like requireGuest, but also requires access to the Module `id`: for that Module's Guest pages and
 * Server Actions. A Guest with other Modules goes to their landing page.
 */
export async function requireGuestModule(id: string) {
  const ctx = await requireGuest();
  if (!ctx.user.moduleAccess.includes(id)) leaveShell(ctx.user);
  return ctx;
}

/**
 * Returns the signed-in User who can take Roll calls (canTakeRollCalls: staff, or a Roll call
 * taker) in an active Facility, with `isStaff` telling which. Everyone else leaves like from a shell that isn't theirs.
 * For the Attendance pages takers share with staff; the rest of Attendance requires staff.
 */
export async function requireRollCallAccess() {
  const { supabase, user } = await requireUser();
  if (!user.facilityActive || !canTakeRollCalls(user)) leaveShell(user);
  return { supabase, user, isStaff: hasAppAccess(user.role) };
}

export type RollCallAccessResult =
  | { status: "ok"; supabase: Supabase; user: User; isStaff: boolean }
  | { status: "unauthenticated" }
  | { status: "forbidden" };

/**
 * requireRollCallAccess without redirecting, for JSON Route Handlers: the same rule
 * (canTakeRollCalls in an active Facility), answering `unauthenticated` for a signed-out caller and
 * `forbidden` for anyone else who can't take Roll calls (no profile included).
 */
export async function resolveRollCallAccess(supabase: Supabase): Promise<RollCallAccessResult> {
  const loaded = await loadViewer(supabase);
  if (loaded.status === "unauthenticated") return { status: "unauthenticated" };
  if (loaded.status === "no-profile" || !loaded.user.facilityActive || !canTakeRollCalls(loaded.user)) {
    return { status: "forbidden" };
  }
  return { status: "ok", supabase, user: loaded.user, isStaff: hasAppAccess(loaded.user.role) };
}

export type StaffAccessResult =
  | { status: "ok"; supabase: Supabase; staff: User }
  | { status: "unauthenticated" }
  | { status: "forbidden" };

/**
 * requireStaff without redirecting, for JSON Route Handlers: the same rule (hasAppAccess in an active Facility),
 * answering `unauthenticated` for a signed-out caller and `forbidden` for everyone else who isn't
 * staff (Student accounts, Guests, pending users, system_admin, inactive Facility, no profile).
 */
export async function resolveStaffAccess(supabase: Supabase): Promise<StaffAccessResult> {
  const loaded = await loadViewer(supabase);
  if (loaded.status === "unauthenticated") return { status: "unauthenticated" };
  if (loaded.status === "no-profile" || !loaded.user.facilityActive || !hasAppAccess(loaded.user.role)) {
    return { status: "forbidden" };
  }
  return { status: "ok", supabase, staff: loaded.user };
}

/** Like requireStaff, but also requires a Facility admin (`facility_admin`) in an active Facility. */
export async function requireFacilityAdmin() {
  const ctx = await requireStaff();
  if (!isFacilityAdminRole(ctx.staff.role)) {
    throw new UserError("errors.adminOnly");
  }
  return ctx;
}

/** Returns the signed-in System admin (`role = 'system_admin'`). Everyone else leaves to their landing page. */
export async function requireSystemAdmin() {
  const { supabase, user } = await requireUser();
  if (user.role !== "system_admin") leaveShell(user);
  return { supabase, user };
}

/**
 * Returns any signed-in User with active app access (shellOf: staff/admin, a student with an active
 * linked Student, or a Guest with access to any Module, in an active Facility). Throws
 * `errors.forbidden` for pending, unlinked, system_admin, or inactive accounts.
 */
export async function requireActiveUser() {
  const ctx = await requireUser();
  if (shellOf(ctx.user) === null) {
    throw new UserError("errors.forbidden");
  }
  return ctx;
}

export type ViewerAccessResult =
  | { status: "ok"; supabase: Supabase; user: User }
  | { status: "unauthenticated" }
  | { status: "forbidden" };

/**
 * requireActiveUser's rule (shellOf) without redirecting or throwing. Used by JSON Route Handlers to return 401/403 cleanly.
 */
export async function resolveActiveViewer(supabase: Supabase): Promise<ViewerAccessResult> {
  const loaded = await loadViewer(supabase);
  if (loaded.status === "unauthenticated") return { status: "unauthenticated" };
  if (loaded.status === "no-profile") return { status: "forbidden" };
  if (shellOf(loaded.user) === null) return { status: "forbidden" };
  return { status: "ok", supabase, user: loaded.user };
}
