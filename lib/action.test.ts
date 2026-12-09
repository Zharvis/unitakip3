import { describe, expect, it } from "vitest";
import { UserError, errorToMessage, idArg, timestampArg } from "@/lib/action";

describe("idArg", () => {
  it("accepts a positive integer", () => {
    expect(idArg(42)).toBe(42);
  });

  it.each([0, 1.5, Number.MAX_SAFE_INTEGER + 1, "42"])("rejects %j", (value) => {
    expect(() => idArg(value)).toThrow(UserError);
  });
});

describe("timestampArg", () => {
  it("passes a timestamp through unchanged, keeping its microseconds", () => {
    expect(timestampArg("2026-12-01T10:00:00.123456+00:00")).toBe("2026-12-01T10:00:00.123456+00:00");
  });

  it("rejects a value that is not a timestamp", () => {
    expect(() => timestampArg("yesterday")).toThrow(UserError);
  });
});

describe("errorToMessage", () => {
  it("converts a UserError into a keyed Message with values", () => {
    expect(errorToMessage(new UserError("errors.tooManyStudents", { max: 200 }))).toEqual({
      key: "errors.tooManyStudents",
      values: { max: 200 },
    });
  });

  it("converts a regular Error with a message into a text Message", () => {
    expect(errorToMessage(new Error("boom"))).toEqual({ text: "boom" });
  });

  it("falls back to errors.generic for empty or non-Error values", () => {
    expect(errorToMessage(new Error(""))).toEqual({ key: "errors.generic" });
    expect(errorToMessage("oops")).toEqual({ key: "errors.generic" });
  });
});
