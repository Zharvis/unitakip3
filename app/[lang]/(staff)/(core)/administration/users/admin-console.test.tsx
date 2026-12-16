import { describe, expect, it, vi } from "vitest";

const { staff } = vi.hoisted(() => ({ staff: { role: "staff" as "staff" | "facility_admin" | "admin" } }));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));
vi.mock("@/lib/auth", () => ({ requireStaff: async () => ({ supabase: {}, staff: { id: "u1", role: staff.role } }) }));
vi.mock("@/lib/i18n/server", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { getI18n: async () => ({ ...testI18n(), locale: "en" }) };
});
vi.mock("@/lib/users", () => ({ listForAdmin: async () => ({ profiles: [], unlinkedStudents: [] }) }));

import { AdminConsole } from "./admin-console";

describe("the Users category", () => {
  it("does not exist for staff who are not facility admins: a 404, not an empty state", async () => {
    staff.role = "staff";

    await expect(AdminConsole()).rejects.toThrow("404");
  });

  it.each(["facility_admin", "admin"] as const)("opens for %s", async (role) => {
    staff.role = role;

    await expect(AdminConsole()).resolves.toBeTruthy();
  });
});
