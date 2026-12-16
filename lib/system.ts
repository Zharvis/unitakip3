// Server-only System console DAL (`/system`): Facility lifecycle, Facility admin recovery,
// System admin management, and unassigned pending User cleanup. All operations go through
// narrow `security definer` Postgres RPCs guarded by `public.is_system_admin()`.
import "server-only";
import type { Role } from "@/lib/access";
import { UserError, check, idArg, parsePublicId, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SystemFacility = {
  id: number;
  publicId: string;
  name: string;
  joinCode: string;
  isActive: boolean;
  createdAt: string;
};

export type SystemFacilityUser = {
  id: string;
  fullName: string;
  email: string;
  role: Role;
};

export type FacilityUserAction =
  | "promote_admin"
  | "demote_to_staff"
  | "demote_to_pending"
  | "remove_pending";

const FACILITY_USER_ACTIONS: ReadonlySet<FacilityUserAction> = new Set([
  "promote_admin",
  "demote_to_staff",
  "demote_to_pending",
  "remove_pending",
]);

export type AdminsAndUnassigned = {
  admins: SystemFacilityUser[];
  unassignedPending: SystemFacilityUser[];
};

const FACILITY_NAME_ERRORS = {
  "23514": "errors.nameRequired",
  P0002: "errors.facilityNotFound",
} as const;

const FACILITY_LOOKUP_ERRORS = {
  P0002: "errors.facilityNotFound",
} as const;

const FACILITY_USER_ROLE_ERRORS = {
  P0002: "errors.userNotFound",
  "55000": "errors.invalidFacilityUserAction",
  "22023": "errors.invalidSelection",
} as const;

const SYSTEM_ADMIN_ROLE_ERRORS = {
  P0001: "errors.lastSystemAdmin",
  P0002: "errors.userNotFound",
  "55000": "errors.invalidFacilityUserAction",
} as const;

const DELETE_UNASSIGNED_ERRORS = {
  P0002: "errors.userAlreadyDeleted",
  "55000": "errors.userNotUnassignedPending",
} as const;

type FacilityRpcRow = {
  id: number;
  public_id: string;
  name: string;
  join_code: string;
  is_active: boolean;
  created_at: string;
};

type UserRpcRow = {
  id: string;
  full_name: string;
  email: string;
  role: Role;
};

function mapFacility(row: FacilityRpcRow): SystemFacility {
  return {
    id: row.id,
    publicId: row.public_id,
    name: row.name,
    joinCode: row.join_code,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

function mapUser(row: UserRpcRow): SystemFacilityUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
  };
}

function parseUuid(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new UserError("errors.invalidSelection");
  }
  return value;
}

function parseFacilityName(value: unknown): string {
  if (typeof value !== "string") throw new UserError("errors.nameRequired");
  const trimmed = value.trim();
  if (trimmed === "") throw new UserError("errors.nameRequired");
  return trimmed;
}

/** Lists every Facility on the platform (`system_admin` only). */
export async function listFacilities(supabase: Supabase): Promise<SystemFacility[]> {
  const { data } = check(await supabase.rpc("system_list_facilities"));
  return data.map(mapFacility);
}

/** Loads one Facility by its 6-character `public_id`, or `null` when malformed or missing. */
export async function getFacilityByPublicId(
  supabase: Supabase,
  publicId: string,
): Promise<SystemFacility | null> {
  const parsed = parsePublicId(publicId);
  if (parsed === null) {
    // Still enforce system_admin access so non-system_admins cannot probe via malformed IDs.
    const { data, error } = await supabase.rpc("system_get_facility", { p_public_id: "" });
    check({ data, error });
    return null;
  }
  const { data } = check(
    await supabase.rpc("system_get_facility", { p_public_id: parsed }).maybeSingle(),
  );
  return data ? mapFacility(data) : null;
}

/**
 * Creates a new active Facility and atomically seeds defaults or copies starting catalogs/settings
 * from `sourceFacilityId` (`system_admin` only).
 */
export async function createFacility(
  supabase: Supabase,
  { name, sourceFacilityId }: { name: unknown; sourceFacilityId?: unknown },
): Promise<SystemFacility> {
  const validName = parseFacilityName(name);
  const validSourceId =
    sourceFacilityId === undefined || sourceFacilityId === null ? null : idArg(sourceFacilityId);
  const { data, error } = await supabase
    .rpc("create_facility", {
      p_name: validName,
      p_source_facility_id: validSourceId ?? undefined,
    })
    .single();
  throwFor(error, FACILITY_NAME_ERRORS);
  return mapFacility(check({ data, error: null }).data);
}

/** Renames an existing Facility (`system_admin` only). */
export async function renameFacility(
  supabase: Supabase,
  facilityId: unknown,
  name: unknown,
): Promise<void> {
  const id = idArg(facilityId);
  const validName = parseFacilityName(name);
  const { error } = await supabase.rpc("system_rename_facility", { p_id: id, p_name: validName });
  throwFor(error, FACILITY_NAME_ERRORS);
}

/** Activates or deactivates a Facility without deleting any data. */
export async function setFacilityActive(
  supabase: Supabase,
  facilityId: unknown,
  isActive: unknown,
): Promise<void> {
  const id = idArg(facilityId);
  if (typeof isActive !== "boolean") throw new UserError("errors.invalidSelection");
  const { error } = await supabase.rpc("system_set_facility_active", {
    p_id: id,
    p_is_active: isActive,
  });
  throwFor(error, FACILITY_LOOKUP_ERRORS);
}

/** Rotates a Facility's join code without modifying existing Users. */
export async function regenerateFacilityCode(
  supabase: Supabase,
  facilityId: unknown,
): Promise<string> {
  const id = idArg(facilityId);
  const { data, error } = await supabase.rpc("system_regenerate_facility_code", { p_id: id });
  throwFor(error, FACILITY_LOOKUP_ERRORS);
  return check({ data, error: null }).data;
}

/** Lists a Facility's Users (only `id`, `fullName`, `email`, `role` — never Student links). */
export async function listFacilityUsers(
  supabase: Supabase,
  facilityId: unknown,
): Promise<SystemFacilityUser[]> {
  const id = idArg(facilityId);
  const { data } = check(await supabase.rpc("system_list_facility_users", { p_facility_id: id }));
  return data.map(mapUser);
}

/**
 * Promotes a `pending`/`staff` User to `facility_admin`, demotes a `facility_admin` (even the
 * sole admin for recovery), or removes a `pending` User from the Facility.
 */
export async function setFacilityUserRole(
  supabase: Supabase,
  facilityId: unknown,
  userId: unknown,
  action: FacilityUserAction,
): Promise<void> {
  const id = idArg(facilityId);
  const validUserId = parseUuid(userId);
  if (!FACILITY_USER_ACTIONS.has(action)) throw new UserError("errors.invalidSelection");
  const { error } = await supabase.rpc("system_set_facility_user_role", {
    p_facility_id: id,
    p_user_id: validUserId,
    p_action: action,
  });
  throwFor(error, FACILITY_USER_ROLE_ERRORS);
}

/** Lists current `system_admin`s and unassigned `pending` Users (`facility_id IS NULL`). */
export async function listAdminsAndUnassigned(supabase: Supabase): Promise<AdminsAndUnassigned> {
  const { data } = check(await supabase.rpc("system_list_admins_and_unassigned"));
  const admins: SystemFacilityUser[] = [];
  const unassignedPending: SystemFacilityUser[] = [];
  for (const row of data) {
    const user = mapUser(row);
    if (user.role === "system_admin") admins.push(user);
    else unassignedPending.push(user);
  }
  return { admins, unassignedPending };
}

/**
 * Promotes an unassigned `pending` User to `system_admin` or demotes another `system_admin` back
 * to unassigned `pending`, blocking self-demotion and demoting the last global `system_admin`.
 */
export async function setSystemAdminRole(
  supabase: Supabase,
  userId: unknown,
  promote: unknown,
  actorId?: string,
): Promise<void> {
  const validUserId = parseUuid(userId);
  if (typeof promote !== "boolean") throw new UserError("errors.invalidSelection");
  const { error } = await supabase.rpc("system_set_system_admin_role", {
    p_user_id: validUserId,
    p_promote: promote,
  });
  if (error?.code === "42501" && !promote && actorId && validUserId === actorId) {
    throw new UserError("errors.ownSystemAdminRole");
  }
  throwFor(error, SYSTEM_ADMIN_ROLE_ERRORS);
}

/** Permanently deletes an unassigned `pending` User (`role = 'pending'` and `facility_id IS NULL`). */
export async function deleteUnassignedPendingUser(
  supabase: Supabase,
  userId: unknown,
): Promise<void> {
  const validUserId = parseUuid(userId);
  const { error } = await supabase.rpc("system_delete_unassigned_pending_user", {
    p_user_id: validUserId,
  });
  throwFor(error, DELETE_UNASSIGNED_ERRORS);
}
