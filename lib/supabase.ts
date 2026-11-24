// The Supabase client every read and Module takes: typed against the one generated schema, with
// RLS scoping it to whoever it is signed in as (getSupabase() in lib/auth.ts on a request).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export type Supabase = SupabaseClient<Database>;
