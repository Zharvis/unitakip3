// The Core Admin User and role management module (see docs/CONTEXT.md, "User" and "Student
// account"): listing accounts with Student-link suggestions, counting pending Users, applying
// ordered role/link changes (a Guest's with their Module access, ADR 0021) with partial-batch
// progress for Undo, correcting a Guest's name, and removing pending Users from the Facility.
//
//   import * as users from "@/lib/users";
//   const overview = await users.listForAdmin(supabase);
//   const { done, error } = await users.setRoles(supabase, staff.id, changes, guestModules);
//
// Every function takes the caller's Supabase client: RLS and database functions decide who may
// read or change Users (`profiles` admin update policy, `keep_one_admin()`, `keep_student_link()`,
// `set_guest_modules()`, `set_guest_name()`, `remove_pending_user_from_facility()`). Untrusted inputs are validated here and SQLSTATE contracts
// are mapped to UserErrors.
import "server-only";
import { type Role, isFacilityAdminRole, isRole } from "@/lib/access";
import { UserError, check, idArg, throwFor } from "@/lib/action";
import { foldForSearch } from "@/lib/search";
import type { Supabase } from "@/lib/supabase";

export const MAX_ROLE_CHANGES = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROLE_UPDATE_ERRORS = {
  "23505": "errors.studentAlreadyLinked",
  "23514": "errors.studentInactive",
  // keep_one_admin() (no SQLSTATE of its own); self-demotion is refused before, so only another admin's concurrent change gets here.
  P0001: "errors.lastAdmin",
} as const;

const ROLL_CALL_TAKER_ERRORS = {
  "23514": "errors.rollCallTakerNotStudent",
} as const;

const GUEST_MODULES_ERRORS = {
  "22023": "errors.pickGuestModule",
  "23514": "errors.moduleNotForGuests",
  P0001: "errors.lastAdmin",
  P0002: "errors.invalidSelection",
} as const;

const GUEST_NAME_ERRORS = {
  "22023": "errors.nameRequired",
  "55000": "errors.userNotGuest",
  P0002: "errors.invalidSelection",
} as const;

const REMOVE_PENDING_ERRORS = {
  P0002: "errors.userAlreadyRemoved",
  "55000": "errors.userNotPendingInFacility",
} as const;

/**
 * One account's new role; `studentId` is the linked Student for student accounts, else null.
 * `modules` is a Guest's whole Module access (Module ids) and is ignored for other roles. `restore`
 * is for Undo only: it lets someone become a Guest again without any Module.
 */
export type RoleChange = { id: string; role: Role; studentId: number | null; modules?: string[]; restore?: true };

export type RoleBatchResult = { done: string[]; error?: Error };

export type MatchAccount = { id: string; fullName: string | null; email: string };
export type MatchStudent = { id: number; first: string; last: string };

export type AdminStudent = {
  id: number;
  firstName: string;
  lastName: string;
  isActive: boolean;
};

export type AdminProfile = {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  studentId: number | null;
  student: AdminStudent | null;
  suggestedStudent: AdminStudent | null;
  /** Holds the Roll call taker grant (ADR 0008); only ever true on a linked Student account. */
  rollCallTaker: boolean;
  /** The ids of the Modules a Guest may use, sorted by id; empty for every other role. */
  moduleAccess: string[];
  createdAt: string;
};

export type AdminUsersOverview = {
  profiles: AdminProfile[];
  /** Active Students no account is linked to yet, ordered by last name then first name. */
  unlinkedStudents: AdminStudent[];
};

// ── Pure helpers ─────────────────────────────────────────────

/** Name parts as folded words, sorted, so word order and accents don't matter. */
const words = (text: string) =>
  foldForSearch(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .sort()
    .join(" ");

/** The local part of an email as bare letters: "mehmet.kaya.2007@…" → "mehmetkaya". */
const emailKey = (email: string) => foldForSearch(email.split("@")[0] ?? "").replace(/[^a-z]/g, "");

/**
 * Suggests the Student a new sign-in probably belongs to, so the admin confirms a match instead of
 * hunting for it in a list. A Google account matches a Student when its name has the same words as
 * the Student's first and last name, or its email's local part spells first+last (either order).
 * Only unambiguous matches count: an account matching two Students, or a Student matched by two
 * accounts, gets no suggestion. Returns account id → Student id.
 */
export function suggestStudentLinks(accounts: MatchAccount[], students: MatchStudent[]): Map<string, number> {
  const keyed = students.map((s) => {
    const first = foldForSearch(s.first).replace(/[^a-z]/g, "");
    const last = foldForSearch(s.last).replace(/[^a-z]/g, "");
    return { id: s.id, name: words(`${s.first} ${s.last}`), mails: new Set([first + last, last + first]) };
  });

  const found = new Map<string, number>();
  const claims = new Map<number, number>();
  for (const a of accounts) {
    const name = a.fullName ? words(a.fullName) : "";
    const mail = emailKey(a.email);
    const hits = keyed.filter((s) => (name !== "" && s.name === name) || (mail !== "" && s.mails.has(mail)));
    if (hits.length !== 1) continue;
    found.set(a.id, hits[0].id);
    claims.set(hits[0].id, (claims.get(hits[0].id) ?? 0) + 1);
  }
  for (const [account, student] of found) if (claims.get(student) !== 1) found.delete(account);
  return found;
}

function parseUuid(value: unknown, errorKey: UserError["key"]): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new UserError(errorKey);
  return value;
}

/** A Guest's Modules, each one of `guestModules`. Whether none is allowed is the database's call: it depends on the current role. */
function parseGuestModules(value: unknown, guestModules: readonly string[]): string[] {
  if (!Array.isArray(value)) throw new UserError("errors.pickGuestModule");
  if (!value.every((m) => guestModules.includes(m))) throw new UserError("errors.moduleNotForGuests");
  return [...new Set<string>(value)];
}

/** Validates one untrusted role change from the client. */
function parseRoleChange(value: unknown, guestModules: readonly string[]): RoleChange {
  if (!value || typeof value !== "object") throw new UserError("errors.invalidRole");
  const { id, role, studentId, modules, restore } = value as Record<string, unknown>;
  const validId = parseUuid(id, "errors.invalidRole");
  if (typeof role !== "string" || !isRole(role) || role === "system_admin") throw new UserError("errors.invalidRole");
  if (role === "guest") {
    const change: RoleChange = { id: validId, role, studentId: null, modules: parseGuestModules(modules, guestModules) };
    return restore === true ? { ...change, restore } : change;
  }
  // A Student account is linked to one Student; the database clears the link for other roles.
  if (role !== "student") return { id: validId, role, studentId: null };
  // An unlinked Student account would just sit in the waiting room.
  if (studentId === null || studentId === undefined) throw new UserError("errors.pickStudent");
  return { id: validId, role, studentId: idArg(studentId) };
}

/**
 * Validates a batch of untrusted role changes (1..MAX_ROLE_CHANGES) and blocks self-demotion when
 * `actorId` is provided. `guestModules` are the ids of the Modules that support Guests.
 */
export function parseRoleChanges(changes: unknown, actorId?: string, guestModules: readonly string[] = []): RoleChange[] {
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > MAX_ROLE_CHANGES) {
    throw new UserError("errors.invalidSelection");
  }
  const parsed = changes.map((change) => parseRoleChange(change, guestModules));
  if (actorId && parsed.some((c) => c.id === actorId && !isFacilityAdminRole(c.role))) {
    throw new UserError("errors.ownAdminRole");
  }
  return parsed;
}

// ── Reads ────────────────────────────────────────────────────

/**
 * Lists all Users (oldest sign-up first) and active unlinked Students for the admin console,
 * attaching each User's linked Student and each pending User's suggested Student match.
 */
export async function listForAdmin(supabase: Supabase): Promise<AdminUsersOverview> {
  const [{ data: profiles }, { data: rawStudents }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, role, student_id, roll_call_taker, created_at, module_access(module_id)").order("created_at").order("id").then(check),
    supabase.from("students").select("id, first_name, last_name, is_active").order("first_name").order("last_name").then(check),
  ]);

  const students: AdminStudent[] = rawStudents.map((s) => ({
    id: s.id,
    firstName: s.first_name,
    lastName: s.last_name,
    isActive: s.is_active,
  }));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const linked = new Set(profiles.map((u) => u.student_id).filter((id): id is number => id !== null));
  // A Student account can be linked to an active Student nobody else is linked to.
  const unlinkedStudents = students.filter((s) => s.isActive && !linked.has(s.id));
  const suggested = suggestStudentLinks(
    profiles.filter((u) => u.role === "pending").map((u) => ({ id: u.id, fullName: u.full_name, email: u.email })),
    unlinkedStudents.map((s) => ({ id: s.id, first: s.firstName, last: s.lastName })),
  );

  return {
    profiles: profiles.map((u) => {
      const student = u.student_id !== null ? (studentById.get(u.student_id) ?? null) : null;
      const matchId = suggested.get(u.id);
      const suggestedStudent = matchId !== undefined ? (studentById.get(matchId) ?? null) : null;
      return {
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        role: u.role,
        studentId: u.student_id,
        student,
        suggestedStudent,
        rollCallTaker: u.roll_call_taker,
        moduleAccess: u.module_access.map((a) => a.module_id).sort(),
        createdAt: u.created_at,
      };
    }),
    unlinkedStudents,
  };
}

/** Counts Users awaiting admin approval (`role = 'pending'`). */
export async function countPending(supabase: Supabase): Promise<number> {
  const { count, error } = await supabase
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("role", "pending");
  if (error) check({ data: null, error });
  return count ?? 0;
}

// ── Commands ─────────────────────────────────────────────────

/**
 * Applies role changes in order: approving one person or a batch, a role edit, removing access, and
 * undoing any of those. Validates the whole batch (including self-demotion) before writing, then
 * stops at the first change that fails and reports which ones went through (`done`), so callers can
 * offer undo for exactly those.
 *
 * A change to `guest` carries the Guest's whole Module access and is applied with it as one step;
 * for an existing Guest it only replaces the Modules. A new Guest needs at least one, unless Undo
 * brings back a Guest who had none (`restore`). The caller passes the ids of the Modules that
 * support Guests (the Core never imports a Module); without them no Guest can be made.
 */
export async function setRoles(
  supabase: Supabase,
  actorId: string,
  changes: unknown,
  guestModules: readonly string[] = [],
): Promise<RoleBatchResult> {
  const done: string[] = [];
  try {
    const parsed = parseRoleChanges(changes, actorId, guestModules);
    for (const { id, role, studentId, modules, restore } of parsed) {
      if (role === "guest") {
        const { error } = await supabase.rpc("set_guest_modules", {
          p_user_id: id,
          p_modules: modules ?? [],
          p_restore: restore ?? false,
        });
        throwFor(error, GUEST_MODULES_ERRORS);
        done.push(id);
        continue;
      }
      const { data, error } = await supabase
        .from("profiles")
        .update({ role, student_id: studentId })
        .eq("id", id)
        .select("id");
      throwFor(error, ROLE_UPDATE_ERRORS);
      if (!data?.length) throw new UserError("errors.invalidSelection");
      done.push(id);
    }
    return { done };
  } catch (e) {
    return { done, error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/**
 * Grants (`on`) or withdraws Roll call taker on a Student account (ADR 0008). Admin-only: the
 * database refuses anyone else and refuses the grant on any account that isn't linked to an active
 * Student. Audited in Core History; no Notification is sent.
 */
export async function setRollCallTaker(supabase: Supabase, id: unknown, on: unknown): Promise<void> {
  const userId = parseUuid(id, "errors.invalidSelection");
  if (typeof on !== "boolean") throw new UserError("errors.invalidSelection");
  const { data, error } = await supabase
    .from("profiles")
    .update({ roll_call_taker: on })
    .eq("id", userId)
    .select("id");
  throwFor(error, ROLL_CALL_TAKER_ERRORS);
  if (!data?.length) throw new UserError("errors.invalidSelection");
}

/** Corrects a Guest's name, which starts as their Google name. Facility admins only; no other role's name can be changed. */
export async function setGuestName(supabase: Supabase, id: unknown, name: unknown): Promise<void> {
  const userId = parseUuid(id, "errors.invalidSelection");
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed === "") throw new UserError("errors.nameRequired");
  const { error } = await supabase.rpc("set_guest_name", { p_user_id: userId, p_name: trimmed });
  throwFor(error, GUEST_NAME_ERRORS);
}

/**
 * Removes a pending User from the caller's Facility by clearing `facility_id` while keeping their
 * sign-in record and `pending` role so they can enter another Facility code in the waiting room;
 * see remove_pending_user_from_facility().
 */
export async function removePendingFromFacility(supabase: Supabase, id: unknown): Promise<void> {
  const userId = parseUuid(id, "errors.invalidSelection");
  const { error } = await supabase.rpc("remove_pending_user_from_facility", { p_id: userId });
  throwFor(error, REMOVE_PENDING_ERRORS);
}
