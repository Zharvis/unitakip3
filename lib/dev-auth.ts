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

/** The seeded dev logins (supabase/seed.sql), picked from the dropdown on /login by key. */
export const devLogins = [
  { key: "facility_admin", label: "Dev Facility Admin (facility_admin)", email: "admin@example.test", password: "admin" },
  { key: "system_admin", label: "Dev System Admin (system_admin)", email: "system@example.test", password: "system" },
  { key: "staff", label: "Dev Staff (staff)", email: "staff@example.test", password: "staff" },
  { key: "student", label: "Mia Hoffmann (student)", email: "student@example.test", password: "student" },
] as const;

/** The email + password behind a dev login choice, or null for an unknown one. */
export function devLoginCredentials(key: string) {
  const login = devLogins.find((l) => l.key === key);
  return login ? { email: login.email, password: login.password } : null;
}
