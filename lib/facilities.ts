// Server DAL for Facility-scoped code management (`get_facility_code`, `regenerate_facility_code`).
import "server-only";
import { check } from "@/lib/action";
import type { Supabase } from "@/lib/supabase";

/**
 * Returns the caller's active Facility's 8-character uppercase Crockford Base32 join code.
 * Restricted to active `facility_admin` (or legacy `admin`) callers via DB RPC.
 */
export async function getFacilityCode(supabase: Supabase): Promise<string> {
  return check(await supabase.rpc("get_facility_code")).data;
}

/**
 * Generates a new unique 8-character uppercase Crockford Base32 Facility code for the caller's
 * active Facility, immediately invalidating the previous code without affecting already-joined Users.
 */
export async function regenerateFacilityCode(supabase: Supabase): Promise<string> {
  return check(await supabase.rpc("regenerate_facility_code")).data;
}
