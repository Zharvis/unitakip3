/**
 * True when the app talks to the local Supabase stack (`supabase start`), never in production.
 * Gates the dev-only email + password sign-in for the seeded dev logins.
 */
export function isLocalSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return false;
  const { hostname } = new URL(url);
  return hostname === "127.0.0.1" || hostname === "localhost";
}
