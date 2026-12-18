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

/** The seeded dev logins (supabase/seed.sql), one button each on /login, sent by key. */
export const devLogins = [
  { key: "facility_admin", label: "Dev Facility Admin (facility_admin)", email: "admin@example.test", password: "admin" },
  { key: "system_admin", label: "Dev System Admin (system_admin)", email: "system@example.test", password: "system" },
  { key: "staff", label: "Dev Staff (staff)", email: "staff@example.test", password: "staff" },
  { key: "student", label: "Mia Hoffmann (student)", email: "student@example.test", password: "student" },
  { key: "student_anna", label: "Anna Becker (student)", email: "student3@example.test", password: "student3" },
  {
    key: "roll_call_taker",
    label: "Jonas Schmidt (student, Roll call taker)",
    email: "taker@example.test",
    password: "taker",
  },
  {
    key: "facility_admin_2",
    label: "Dev Facility Admin 2 (facility_admin, Second Facility)",
    email: "admin2@example.test",
    password: "admin2",
  },
  {
    key: "student_facility_2",
    label: "Paul Richter (student, Second Facility)",
    email: "student2@example.test",
    password: "student2",
  },
] as const;

/** The email + password behind a dev login choice, or null for an unknown one. */
export function devLoginCredentials(key: string) {
  const login = devLogins.find((l) => l.key === key);
  return login ? { email: login.email, password: login.password } : null;
}
