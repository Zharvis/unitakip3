import { describe, expect, it } from "vitest";
import { UserError, errorToMessage, idArg, parsePublicId, timestampArg } from "@/lib/action";

describe("parsePublicId", () => {
  it.each([
    ["012345", "012345"],
    ["k9x2m8", "k9x2m8"],
    ["abcdefghjkmnpqrstvwxyz".slice(0, 6), "abcdef"],
    ["ghjkmn", "ghjkmn"],
    ["pqrstv", "pqrstv"],
    ["vwxyz9", "vwxyz9"],
  ])("accepts valid 6-char lowercase Crockford Base32 %j", (input, expected) => {
    expect(parsePublicId(input)).toBe(expected);
  });

  it.each([
    ["K9X2M8"],
    ["Abc123"],
    [""],
    ["a"],
    ["12345"],
    ["1234567"],
    ["42"],
    ["i12345"],
    ["l12345"],
    ["o12345"],
    ["u12345"],
    ["abc-12"],
    ["abc 12"],
    ["abc_12"],
    [123456],
    [null],
    [undefined],
    [{}],
  ])("rejects %j as null", (input) => {
    expect(parsePublicId(input)).toBeNull();
  });
});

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
