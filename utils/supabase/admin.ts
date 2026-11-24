import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { Supabase } from "@/lib/supabase";

/**
 * Service-role Supabase client for privileged server-only Core operations (such as sending and
 * settling Notifications). Reads runtime environment variables on demand so build-time evaluation
 * does not require runtime secrets.
 */
export function createAdminClient(): Supabase {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) for server admin client.");
  if (!secretKey) throw new Error("Missing SUPABASE_SECRET_KEY for server admin client.");
  return createClient<Database>(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
