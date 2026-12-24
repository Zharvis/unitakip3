// Creates Users on the local stack and signs them in without the login page. Shared by the e2e
// fixtures (fixtures.ts) and `pnpm look` (scripts/look.mjs). Node runs this file as it is for
// `pnpm look`, so imports from "@/" have to be `import type`.
import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export type TestUser = { id: string; email: string; password: string };

const env = () => ({
  url: process.env.TEST_SUPABASE_URL!,
  publishableKey: process.env.TEST_SUPABASE_PUBLISHABLE_KEY!,
  secretKey: process.env.TEST_SUPABASE_SECRET_KEY!,
});

/** A service-role client: bypasses RLS. */
export function serviceClient(): SupabaseClient<Database> {
  const { url, secretKey } = env();
  return createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * A User called `name` with `profile` on their profile. Onboarding counts as done, so its dialog
 * never covers the page. The id is added to `created` as soon as the User exists, so the caller can
 * delete them also when the profile is refused.
 */
export async function createUser(
  db: SupabaseClient<Database>,
  created: string[],
  name: string,
  profile: Database["public"]["Tables"]["profiles"]["Update"],
): Promise<TestUser> {
  const email = `e2e-${randomUUID()}@example.test`;
  const password = randomUUID();
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (error || !data.user) throw new Error(`Creating the User ${name} failed: ${error?.message ?? "no user"}`);
  created.push(data.user.id);
  const updated = await db
    .from("profiles")
    .update({ onboarded_at: new Date().toISOString(), ...profile })
    .eq("id", data.user.id)
    .select()
    .single();
  if (updated.error) throw new Error(`The profile of the User ${name} failed: ${updated.error.message}`);
  return { id: data.user.id, email, password };
}

/**
 * The cookies the app's Supabase client reads for `user`'s session: signs in on a server client
 * like the app's (utils/supabase/server.ts) and keeps what it would have set.
 */
export async function sessionCookies(user: TestUser) {
  const { url, publishableKey } = env();
  const jar = new Map<string, string>();
  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => cookies.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  const { error } = await supabase.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw new Error(`Sign-in as ${user.email} failed: ${error.message}`);
  return [...jar].map(([name, value]) => ({ name, value }));
}
