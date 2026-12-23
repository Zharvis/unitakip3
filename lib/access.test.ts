import { describe, expect, it, test } from "vitest";
import { hasAppAccess, homePath, isFacilityAdminRole, isPublicPath, movedPath, movedUrl } from "@/lib/access";

describe("isPublicPath", () => {
  it("lets signed-out visitors open the landing page", () => {
    expect(isPublicPath("/")).toBe(true);
  });

  it("keeps login (with its OAuth callback) and the legal pages public", () => {
    for (const p of ["/login", "/login/callback", "/privacy", "/terms"]) expect(isPublicPath(p), p).toBe(true);
  });

  it("keeps every app page behind sign-in", () => {
    for (const p of ["/board", "/students", "/students/12", "/groups/3/plan", "/home", "/me", "/me/week", "/me/week/uni-plan/edit", "/guest", "/guest/laundry", "/my-week", "/waiting", "/administration", "/administration/users", "/system", "/system/facilities"])
      expect(isPublicPath(p), p).toBe(false);
  });
});

describe("hasAppAccess", () => {
  test.each([
    { role: "staff" as const, expected: true },
    { role: "facility_admin" as const, expected: true },
    { role: "student" as const, expected: false },
    { role: "guest" as const, expected: false },
    { role: "pending" as const, expected: false },
    { role: "system_admin" as const, expected: false },
  ])("returns $expected for $role", ({ role, expected }) => {
    expect(hasAppAccess(role)).toBe(expected);
  });
});

describe("isFacilityAdminRole", () => {
  test.each([
    { role: "facility_admin" as const, expected: true },
    { role: "staff" as const, expected: false },
    { role: "student" as const, expected: false },
    { role: "guest" as const, expected: false },
    { role: "pending" as const, expected: false },
    { role: "system_admin" as const, expected: false },
  ])("returns $expected for $role", ({ role, expected }) => {
    expect(isFacilityAdminRole(role)).toBe(expected);
  });
});

describe("homePath", () => {
  test.each([
    { label: "system_admin -> /system", user: { role: "system_admin" as const, studentId: null, facilityActive: false, moduleAccess: [] }, expected: "/system" },
    { label: "active staff -> /home", user: { role: "staff" as const, studentId: null, facilityActive: true, moduleAccess: [] }, expected: "/home" },
    { label: "active facility_admin -> /home", user: { role: "facility_admin" as const, studentId: null, facilityActive: true, moduleAccess: [] }, expected: "/home" },
    { label: "active linked student -> /me", user: { role: "student" as const, studentId: 7, facilityActive: true, moduleAccess: [] }, expected: "/me" },
    { label: "active unlinked student -> /waiting", user: { role: "student" as const, studentId: null, facilityActive: true, moduleAccess: [] }, expected: "/waiting" },
    { label: "active pending -> /waiting", user: { role: "pending" as const, studentId: null, facilityActive: true, moduleAccess: [] }, expected: "/waiting" },
    { label: "active guest with a Module -> /guest", user: { role: "guest" as const, studentId: null, facilityActive: true, moduleAccess: ["laundry"] }, expected: "/guest" },
    { label: "active guest without a Module -> /waiting", user: { role: "guest" as const, studentId: null, facilityActive: true, moduleAccess: [] }, expected: "/waiting" },
    { label: "inactive guest -> /waiting", user: { role: "guest" as const, studentId: null, facilityActive: false, moduleAccess: ["laundry"] }, expected: "/waiting" },
    { label: "inactive staff -> /waiting", user: { role: "staff" as const, studentId: null, facilityActive: false, moduleAccess: [] }, expected: "/waiting" },
    { label: "inactive facility_admin -> /waiting", user: { role: "facility_admin" as const, studentId: null, facilityActive: false, moduleAccess: [] }, expected: "/waiting" },
    { label: "inactive linked student -> /waiting", user: { role: "student" as const, studentId: 7, facilityActive: false, moduleAccess: [] }, expected: "/waiting" },
    { label: "inactive unlinked student -> /waiting", user: { role: "student" as const, studentId: null, facilityActive: false, moduleAccess: [] }, expected: "/waiting" },
    { label: "inactive pending -> /waiting", user: { role: "pending" as const, studentId: null, facilityActive: false, moduleAccess: [] }, expected: "/waiting" },
  ])("$label", ({ user, expected }) => {
    expect(homePath(user)).toBe(expected);
  });
});

describe("movedPath", () => {
  it("moves My week and every page under it to /me/week", () => {
    expect(movedPath("/my-week")).toBe("/me/week");
    expect(movedPath("/my-week/uni-plan")).toBe("/me/week/uni-plan");
    expect(movedPath("/my-week/uni-plan/edit")).toBe("/me/week/uni-plan/edit");
  });

  it("keeps a trailing slash's page", () => {
    expect(movedPath("/my-week/")).toBe("/me/week/");
  });

  it.each([
    ["/settings/general", "/administration/general"],
    ["/settings/schedules", "/administration/schedules"],
    ["/settings/attendance", "/administration/attendance"],
    ["/settings/duties", "/administration/duties"],
    ["/admin", "/administration/users"],
    ["/inbox/settings", "/settings#notifications"],
    ["/me/inbox/settings", "/settings#notifications"],
  ])("moves the old Settings and admin console page %s to %s", (from, to) => {
    expect(movedPath(from)).toBe(to);
  });

  it.each([
    ["/my-week/uni-plan", "?week=3", "/me/week/uni-plan?week=3"],
    ["/inbox/settings", "", "/settings#notifications"],
    ["/me/inbox/settings", "?x=1", "/settings?x=1#notifications"],
    ["/settings/duties", "?x=1", "/administration/duties?x=1"],
  ])("redirects %s%s keeping its query string", (path, search, to) => {
    expect(movedUrl(path, search)).toBe(to);
  });

  it("leaves every other path where it is", () => {
    expect(movedUrl("/board", "?t=1")).toBeNull();
    for (const p of [
      "/",
      "/me",
      "/me/week",
      "/home",
      "/board",
      "/my-weekly",
      "/students/my-week",
      "/administration",
      "/administration/history",
      "/history",
      "/settings",
      "/inbox",
      "/me/inbox",
      "/settingsx",
      "/history/board",
      "/admins",
      "/locations",
      "/locations/3",
    ])
      expect(movedPath(p), p).toBeNull();
  });
});
