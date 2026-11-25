// Pure unit tests for Duty type validation and active-entry filtering (Spec #134, Ticket #135).
import { describe, expect, test } from "vitest";
import { UserError } from "@/lib/action";
import {
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  validateDutyTypeInput,
  type DutyType,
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
  test("trims name and normalizes line breaks in instructions while preserving internal newlines", () => {
    expect(
      validateDutyTypeInput({
        name: "  Kitchen cleanup  ",
        description: "  Wipe counters\r\nSweep floor\rTake out trash  ",
      }),
    ).toEqual({
      name: "Kitchen cleanup",
      description: "Wipe counters\nSweep floor\nTake out trash",
    });
  });

  test("turns blank, null, or omitted instructions into null", () => {
    expect(validateDutyTypeInput({ name: "Tea service" })).toEqual({ name: "Tea service", description: null });
    expect(validateDutyTypeInput({ name: "Tea service", description: null })).toEqual({
      name: "Tea service",
      description: null,
    });
    expect(validateDutyTypeInput({ name: "Tea service", description: "  \n\t  " })).toEqual({
      name: "Tea service",
      description: null,
    });
  });

  test("rejects a blank or whitespace-only name", () => {
    expect(userError(() => validateDutyTypeInput({ name: "" })).key).toBe("errors.nameRequired");
    expect(userError(() => validateDutyTypeInput({ name: "   \t\n " })).key).toBe("errors.nameRequired");
  });

  test("enforces the 120-character trimmed bound on name", () => {
    const exact = "a".repeat(DUTY_TYPE_NAME_MAX);
    expect(validateDutyTypeInput({ name: `  ${exact}  ` })).toEqual({ name: exact, description: null });

    const err = userError(() => validateDutyTypeInput({ name: "a".repeat(DUTY_TYPE_NAME_MAX + 1) }));
    expect(err.key).toBe("duties.errors.nameTooLong");
    expect(err.values).toEqual({ max: DUTY_TYPE_NAME_MAX });
  });

  test("enforces the 1,000-character trimmed bound on instructions", () => {
    const exact = "x".repeat(DUTY_TYPE_DESCRIPTION_MAX);
    expect(validateDutyTypeInput({ name: "Hallway", description: `\n ${exact} \n` })).toEqual({
      name: "Hallway",
      description: exact,
    });

    const err = userError(() =>
      validateDutyTypeInput({ name: "Hallway", description: "x".repeat(DUTY_TYPE_DESCRIPTION_MAX + 1) }),
    );
    expect(err.key).toBe("duties.errors.descriptionTooLong");
    expect(err.values).toEqual({ max: DUTY_TYPE_DESCRIPTION_MAX });
  });
});

describe("activeDutyTypes", () => {
  test("filters out retired Duty types while keeping display order", () => {
    const list: DutyType[] = [
      { id: 1, name: "Kitchen", description: null, position: 1, retiredAt: null },
      { id: 2, name: "Old chore", description: "Retired", position: 2, retiredAt: "2026-11-25T10:00:00Z" },
      { id: 3, name: "Hallway", description: "Sweep", position: 3, retiredAt: null },
    ];
    expect(activeDutyTypes(list).map((d) => d.id)).toEqual([1, 3]);
  });
});
