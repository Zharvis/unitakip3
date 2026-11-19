import { describe, expect, it } from "vitest";
import { homePath, isPublicPath } from "@/lib/access";

describe("isPublicPath", () => {
  it("lets signed-out visitors open the landing page", () => {
    expect(isPublicPath("/")).toBe(true);
  });

  it("keeps login (with its OAuth callback) and the legal pages public", () => {
    for (const p of ["/login", "/login/callback", "/privacy", "/terms"]) expect(isPublicPath(p), p).toBe(true);
  });

  it("keeps every app page behind sign-in", () => {
    for (const p of ["/board", "/students", "/students/12", "/groups/3/plan", "/my-week", "/waiting", "/admin"])
      expect(isPublicPath(p), p).toBe(false);
  });
});

describe("homePath", () => {
  it("sends staff and admins to the board", () => {
    expect(homePath({ role: "staff", studentId: null })).toBe("/board");
    expect(homePath({ role: "admin", studentId: null })).toBe("/board");
  });

  it("sends a Student account with a linked Student to My week", () => {
    expect(homePath({ role: "student", studentId: 7 })).toBe("/my-week");
  });

  it("sends pending users and unlinked student users to the waiting room", () => {
    expect(homePath({ role: "pending", studentId: null })).toBe("/waiting");
    expect(homePath({ role: "student", studentId: null })).toBe("/waiting");
  });
});
