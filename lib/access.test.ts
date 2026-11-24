import { describe, expect, it } from "vitest";
import { homePath, isPublicPath, movedPath } from "@/lib/access";

describe("isPublicPath", () => {
  it("lets signed-out visitors open the landing page", () => {
    expect(isPublicPath("/")).toBe(true);
  });

  it("keeps login (with its OAuth callback) and the legal pages public", () => {
    for (const p of ["/login", "/login/callback", "/privacy", "/terms"]) expect(isPublicPath(p), p).toBe(true);
  });

  it("keeps every app page behind sign-in", () => {
    for (const p of ["/board", "/students", "/students/12", "/groups/3/plan", "/home", "/me", "/me/week", "/me/week/uni-plan/edit", "/my-week", "/waiting", "/admin"])
      expect(isPublicPath(p), p).toBe(false);
  });
});

describe("homePath", () => {
  it("sends staff and admins to Home", () => {
    expect(homePath({ role: "staff", studentId: null })).toBe("/home");
    expect(homePath({ role: "admin", studentId: null })).toBe("/home");
  });

  it("sends a Student account with a linked Student to their Home", () => {
    expect(homePath({ role: "student", studentId: 7 })).toBe("/me");
  });

  it("sends pending users and unlinked student users to the waiting room", () => {
    expect(homePath({ role: "pending", studentId: null })).toBe("/waiting");
    expect(homePath({ role: "student", studentId: null })).toBe("/waiting");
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

  it("leaves every other path where it is", () => {
    for (const p of ["/", "/me", "/me/week", "/home", "/board", "/my-weekly", "/students/my-week"]) expect(movedPath(p), p).toBeNull();
  });
});
