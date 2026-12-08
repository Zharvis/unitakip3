// Pure unit tests for Duty type and Duty area validation and code suggestion (Spec #134, #147).
import { describe, expect, test } from "vitest";
import { UserError } from "@/lib/action";
import {
  DUTY_AREA_NAME_MAX,
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  suggestDutyTypeCode,
  validateDutyAreaInput,
  validateDutyTypeInput,
} from "./duty-types-validation";

function userError(fn: () => unknown): UserError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(UserError);
    return e as UserError;
  }
  throw new Error("Expected UserError to be thrown");
}

describe("validateDutyTypeInput", () => {
  test("trims name, trims and uppercases code, and normalizes line breaks in instructions while preserving internal newlines", () => {
    expect(
      validateDutyTypeInput({
        name: "  Kitchen cleanup  ",
        code: "  kc  ",
        description: "  Wipe counters\r\nSweep floor\rTake out trash  ",
      }),
    ).toEqual({
      name: "Kitchen cleanup",
      code: "KC",
      description: "Wipe counters\nSweep floor\nTake out trash",
    });
  });

  test("turns blank or omitted instructions into null", () => {
    expect(validateDutyTypeInput({ name: "Tea service", code: "TS" })).toEqual({
      name: "Tea service",
      code: "TS",
      description: null,
    });
    expect(validateDutyTypeInput({ name: "Tea service", code: "TS", description: "  \n\t  " })).toEqual({
      name: "Tea service",
      code: "TS",
      description: null,
    });
  });

  test("accepts 1 to 4 uppercase/lowercased Unicode letters and digits as code", () => {
    expect(validateDutyTypeInput({ name: "Single", code: "a" }).code).toBe("A");
    expect(validateDutyTypeInput({ name: "Alnum", code: "y1" }).code).toBe("Y1");
    expect(validateDutyTypeInput({ name: "Turkish", code: "çöüş" }).code).toBe("ÇÖÜŞ");
    expect(validateDutyTypeInput({ name: "NFD Unicode", code: "c\u0327o\u0308" }).code).toBe("ÇÖ");
  });

  test.each([
    ["   \t\n ", "duties.errors.codeRequired"],
    ["A B", "duties.errors.codeInvalid"],
    ["A_B", "duties.errors.codeInvalid"],
    ["AB-1", "duties.errors.codeInvalid"],
  ])("rejects the code %j with %s", (code, key) => {
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code })).key).toBe(key);
  });

  test("rejects a code over 4 characters", () => {
    const err = userError(() => validateDutyTypeInput({ name: "Kitchen", code: "ABCDE" }));
    expect(err.key).toBe("duties.errors.codeTooLong");
    expect(err.values).toEqual({ max: DUTY_TYPE_CODE_MAX });
  });

  test("rejects a whitespace-only name", () => {
    expect(userError(() => validateDutyTypeInput({ name: "   \t\n ", code: "KC" })).key).toBe("errors.nameRequired");
  });

  test("enforces the 120-character trimmed bound on name", () => {
    const exact = "a".repeat(DUTY_TYPE_NAME_MAX);
    expect(validateDutyTypeInput({ name: `  ${exact}  `, code: "AA" })).toEqual({
      name: exact,
      code: "AA",
      description: null,
    });

    const err = userError(() => validateDutyTypeInput({ name: "a".repeat(DUTY_TYPE_NAME_MAX + 1), code: "AA" }));
    expect(err.key).toBe("duties.errors.nameTooLong");
    expect(err.values).toEqual({ max: DUTY_TYPE_NAME_MAX });
  });

  test("enforces the 1,000-character trimmed bound on instructions", () => {
    const exact = "x".repeat(DUTY_TYPE_DESCRIPTION_MAX);
    expect(validateDutyTypeInput({ name: "Hallway", code: "HW", description: `\n ${exact} \n` })).toEqual({
      name: "Hallway",
      code: "HW",
      description: exact,
    });

    const err = userError(() =>
      validateDutyTypeInput({ name: "Hallway", code: "HW", description: "x".repeat(DUTY_TYPE_DESCRIPTION_MAX + 1) }),
    );
    expect(err.key).toBe("duties.errors.descriptionTooLong");
    expect(err.values).toEqual({ max: DUTY_TYPE_DESCRIPTION_MAX });
  });
});

describe("suggestDutyTypeCode", () => {
  test.each([
    ["--- / !!!", ""],
    ["Kitchen cleanup", "KC"],
    ["Çay Ocağı", "ÇO"],
    ["One Two Three Four Five", "OTTF"],
    ["1. Kat Temizlik", "1KT"],
    ["Abdestlik", "AB"],
    ["X", "X"],
  ])("derives %j as %j: initials of up to 4 words, or a one-word prefix of 2", (name, code) => {
    expect(suggestDutyTypeCode(name, [])).toBe(code);
  });

  test("avoids collisions case-insensitively while staying within 4 characters", () => {
    expect(suggestDutyTypeCode("Kitchen cleanup", ["KC"])).toBe("KC2");
    expect(suggestDutyTypeCode("Kitchen cleanup", ["kc", "KC2"])).toBe("KC3");
    expect(suggestDutyTypeCode("One Two Three Four", ["OTTF"])).toBe("OTT2");

    const taken = ["OTTF", "OTT2", "OTT3", "OTT4", "OTT5", "OTT6", "OTT7", "OTT8", "OTT9"];
    expect(suggestDutyTypeCode("One Two Three Four", taken)).toBe("OT10");
  });
});

describe("validateDutyAreaInput", () => {
  test("rejects a whitespace-only name", () => {
    expect(userError(() => validateDutyAreaInput({ name: "  \t\n " })).key).toBe("errors.nameRequired");
  });

  test("enforces the 120-character trimmed bound", () => {
    const exact = "a".repeat(DUTY_AREA_NAME_MAX);
    expect(validateDutyAreaInput({ name: `  ${exact}  ` })).toEqual({ name: exact });

    const err = userError(() => validateDutyAreaInput({ name: "a".repeat(DUTY_AREA_NAME_MAX + 1) }));
    expect(err.key).toBe("duties.errors.nameTooLong");
    expect(err.values).toEqual({ max: DUTY_AREA_NAME_MAX });
  });
});
