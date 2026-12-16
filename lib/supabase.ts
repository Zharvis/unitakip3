// The Supabase client every read and Module takes: typed against the one generated schema, with
// RLS scoping it to whoever it is signed in as (getSupabase() in lib/auth.ts on a request).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export type Supabase = SupabaseClient<Database>;

/**
 * Placeholder for Postgres `public_id` on generated `.insert()` types. The `BEFORE INSERT`
 * trigger `assign_public_id()` populates `public_id` with collision retry when omitted; no SQL
 * `DEFAULT` is used because a column `DEFAULT` runs before `BEFORE INSERT` triggers and would
 * skip collision retry.
 */
export const GENERATED_PUBLIC_ID = undefined as unknown as string;

/**
 * Placeholder for Postgres `join_code` on `facilities.Insert` types. The `BEFORE INSERT` trigger
 * `assign_facility_join_code()` populates `join_code` with collision retry when omitted.
 */
export const GENERATED_JOIN_CODE = GENERATED_PUBLIC_ID;
