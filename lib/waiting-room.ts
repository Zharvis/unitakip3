// Server DAL for waiting room Facility onboarding (`join_facility_by_code`, `leave_facility`).
import "server-only";
import { UserError, throwFor } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";

const JOIN_ERRORS = {
  P0429: "errors.facilityCodeRateLimit",
  "55000": "errors.forbidden",
  "42501": "errors.forbidden",
} as const;

const LEAVE_ERRORS = {
  "42501": "errors.forbidden",
} as const;

export type JoinedFacility = {
  facilityId: number;
  facilityName: string;
};

/**
 * Joins an active Facility using its 8-character Facility code (case-insensitive, spaces and
 * hyphens ignored). Throws `errors.invalidFacilityCode` for malformed, nonexistent, or inactive
 * codes, and `errors.facilityCodeRateLimit` when rate-limited.
 */
export async function joinFacilityByCode(supabase: Supabase, rawCode: string): Promise<JoinedFacility> {
  const { data, error } = await supabase.rpc("join_facility_by_code", { p_code: rawCode });
  throwFor(error, JOIN_ERRORS);

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.joined || row.facility_id == null || row.facility_name == null) {
    throw new UserError("errors.invalidFacilityCode");
  }
  return { facilityId: row.facility_id, facilityName: row.facility_name };
}

/** Clears `profiles.facility_id` for a `pending` User so they can enter a different Facility code. */
export async function leaveFacility(supabase: Supabase): Promise<void> {
  const { error } = await supabase.rpc("leave_facility");
  throwFor(error, LEAVE_ERRORS);
}
