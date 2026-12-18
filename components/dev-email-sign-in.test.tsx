import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";
import { DevEmailSignIn } from "@/components/dev-email-sign-in";

const sent = vi.hoisted(() => [] as Record<string, FormDataEntryValue>[]);

vi.mock("@/app/[lang]/login/actions", () => ({
  signInWithPasswordDev: async (_: ActionState, form: FormData): Promise<ActionState> => {
    sent.push(Object.fromEntries(form));
    return null;
  },
}));
vi.mock("@/lib/i18n/server", () => ({ getI18n: async () => ({ t: (key: string) => key }) }));
vi.mock("@/lib/i18n/client", () => {
  const t = Object.assign((key: string) => key, { message: (m: { key: string }) => m.key });
  return { useI18n: () => ({ t }) };
});

beforeEach(() => {
  sent.length = 0;
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
});
afterEach(() => vi.unstubAllEnvs());

// Labels and keys are the seeded dev logins (supabase/seed.sql), one button each.
test.each([
  ["Dev Facility Admin (facility_admin)", "facility_admin"],
  ["Dev System Admin (system_admin)", "system_admin"],
  ["Dev Staff (staff)", "staff"],
  ["Mia Hoffmann (student)", "student"],
])("the %s button signs in as %s in one click", async (label, key) => {
  const user = userEvent.setup();
  render(await DevEmailSignIn());

  await user.click(screen.getByRole("button", { name: label }));

  await waitFor(() => expect(sent).toEqual([{ login: key }]));
});

test("shows nothing outside the local stack", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  expect(await DevEmailSignIn()).toBeNull();
});
