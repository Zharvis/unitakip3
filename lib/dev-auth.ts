/**
 * True when the app talks to the local Supabase stack (`supabase start`), never in production.
 * Gates the dev-only email sign-in: local Auth delivers its emails to Mailpit, not to real inboxes.
 */
export function isLocalSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return false;
  const { hostname } = new URL(url);
  return hostname === "127.0.0.1" || hostname === "localhost";
}

/** Mailpit, the local stack's inbox for Auth emails (see supabase/config.toml, [local_smtp]). */
export const MAILPIT_URL = "http://127.0.0.1:54324";
