import { describe, expect, it } from "vitest";
import { devLoginCredentials } from "@/lib/dev-auth";

// Expected values come from the seeded dev logins in supabase/seed.sql.
describe("devLoginCredentials", () => {
  it.each([
    ["admin", { email: "admin@example.test", password: "admin" }],
    ["staff", { email: "staff@example.test", password: "staff" }],
    ["student", { email: "student@example.test", password: "student" }],
  ])("maps the %s choice to its seeded login", (key, credentials) => {
    expect(devLoginCredentials(key)).toEqual(credentials);
  });

  it.each(["", "root", "Admin", "admin@example.test"])("rejects the unknown choice %j", (key) => {
    expect(devLoginCredentials(key)).toBeNull();
  });
});
