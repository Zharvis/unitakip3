import { describe, expect, it } from "vitest";
import { UserError, idArg } from "@/lib/action";

describe("idArg", () => {
  it("accepts a positive integer", () => {
    expect(idArg(42)).toBe(42);
  });

  it.each([0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1, "42", null, undefined, {}])("rejects %j", (value) => {
    expect(() => idArg(value)).toThrow(UserError);
  });
});
