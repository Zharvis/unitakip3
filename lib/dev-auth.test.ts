import { describe, expect, it } from "vitest";
import { devLoginCredentials } from "@/lib/dev-auth";

// Expected values come from the seeded dev logins in supabase/seed.sql.
describe("devLoginCredentials", () => {
  it.each([
    ["facility_admin", { email: "admin@example.test", password: "admin" }],
    ["system_admin", { email: "system@example.test", password: "system" }],
    ["staff", { email: "staff@example.test", password: "staff" }],
    ["student", { email: "student@example.test", password: "student" }],
    ["student_anna", { email: "student3@example.test", password: "student3" }],
    ["roll_call_taker", { email: "taker@example.test", password: "taker" }],
    ["facility_admin_2", { email: "admin2@example.test", password: "admin2" }],
    ["student_facility_2", { email: "student2@example.test", password: "student2" }],
  ])("maps the %s choice to its seeded login", (key, credentials) => {
    expect(devLoginCredentials(key)).toEqual(credentials);
  });

  it.each(["", "root", "admin", "Admin", "admin@example.test", "system@example.test"])(
    "rejects the unknown choice %j",
    (key) => {
      expect(devLoginCredentials(key)).toBeNull();
    },
  );
});
