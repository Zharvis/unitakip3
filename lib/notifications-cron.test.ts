import { describe, expect, it } from "vitest";
import { verifyCronSecret } from "./notifications-server";

describe("verifyCronSecret", () => {
  it("accepts a matching Bearer token", () => {
    expect(verifyCronSecret("Bearer super-secret-token", "super-secret-token")).toBe(true);
  });

  it("accepts case-insensitive Bearer scheme", () => {
    expect(verifyCronSecret("bearer super-secret-token", "super-secret-token")).toBe(true);
  });

  it("rejects missing Authorization header", () => {
    expect(verifyCronSecret(null, "super-secret-token")).toBe(false);
    expect(verifyCronSecret("", "super-secret-token")).toBe(false);
  });

  it("rejects non-Bearer authorization schemes", () => {
    expect(verifyCronSecret("Basic super-secret-token", "super-secret-token")).toBe(false);
    expect(verifyCronSecret("super-secret-token", "super-secret-token")).toBe(false);
  });

  it("rejects wrong tokens of same or different length", () => {
    expect(verifyCronSecret("Bearer super-secret-tokeX", "super-secret-token")).toBe(false);
    expect(verifyCronSecret("Bearer short", "super-secret-token")).toBe(false);
    expect(verifyCronSecret("Bearer super-secret-token-extra", "super-secret-token")).toBe(false);
  });

  it("rejects cleanly when CRON_SECRET is unset or blank", () => {
    expect(verifyCronSecret("Bearer anything", undefined)).toBe(false);
    expect(verifyCronSecret("Bearer anything", "")).toBe(false);
    expect(verifyCronSecret("Bearer anything", "   ")).toBe(false);
    expect(verifyCronSecret("Bearer ", "   ")).toBe(false);
  });
});
