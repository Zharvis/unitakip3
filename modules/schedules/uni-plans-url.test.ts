import { describe, expect, test } from "vitest";
import { uniPlansHref } from "./uni-plans-url";

describe("uniPlansHref", () => {
  test.each([
    [{ group: null, attention: null, sort: null }, "/submissions"],
    [{ group: "g7x2m8", attention: null, sort: null }, "/submissions?group=g7x2m8"],
    [{ group: "g7x2m8", attention: "outOfDate" as const, sort: "asc" as const }, "/submissions?group=g7x2m8&attention=outOfDate&sort=asc"],
  ])("builds %j -> %s", (input, expected) => {
    expect(uniPlansHref(input)).toBe(expected);
  });
});
