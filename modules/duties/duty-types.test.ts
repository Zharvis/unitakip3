// Pure unit tests for Duty type validation, code suggestion, and active-entry filtering (Spec #134, #147).
import { describe, expect, test } from "vitest";
import { UserError } from "@/lib/action";
import {
  DUTY_AREA_NAME_MAX,
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  activeDutyTypes,
  groupByDutyArea,
  suggestDutyTypeCode,
  validateDutyAreaInput,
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

  test("turns blank, null, or omitted instructions into null", () => {
    expect(validateDutyTypeInput({ name: "Tea service", code: "TS" })).toEqual({
      name: "Tea service",
      code: "TS",
      description: null,
    });
    expect(validateDutyTypeInput({ name: "Tea service", code: "ts", description: null })).toEqual({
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
    expect(validateDutyTypeInput({ name: "More Turkish", code: "ğİd3" }).code).toBe("ĞİD3");
    expect(validateDutyTypeInput({ name: "NFD Unicode", code: "c\u0327o\u0308" }).code).toBe("ÇÖ");
  });

  test("rejects a blank or whitespace-only code", () => {
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code: "" })).key).toBe(
      "duties.errors.codeRequired",
    );
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code: "   \t\n " })).key).toBe(
      "duties.errors.codeRequired",
    );
  });

  test("rejects a code over 4 characters", () => {
    const err = userError(() => validateDutyTypeInput({ name: "Kitchen", code: "ABCDE" }));
    expect(err.key).toBe("duties.errors.codeTooLong");
    expect(err.values).toEqual({ max: DUTY_TYPE_CODE_MAX });

    const unicodeErr = userError(() => validateDutyTypeInput({ name: "Kitchen", code: "ÇÖÜŞĞ" }));
    expect(unicodeErr.key).toBe("duties.errors.codeTooLong");
    expect(unicodeErr.values).toEqual({ max: DUTY_TYPE_CODE_MAX });
  });

  test("rejects codes with internal whitespace or non-alphanumeric symbols", () => {
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code: "A B" })).key).toBe(
      "duties.errors.codeInvalid",
    );
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code: "A\tB" })).key).toBe(
      "duties.errors.codeInvalid",
    );
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code: "AB-1" })).key).toBe(
      "duties.errors.codeInvalid",
    );
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code: "A_B" })).key).toBe(
      "duties.errors.codeInvalid",
    );
    expect(userError(() => validateDutyTypeInput({ name: "Kitchen", code: "AB!" })).key).toBe(
      "duties.errors.codeInvalid",
    );
  });

  test("rejects a blank or whitespace-only name", () => {
    expect(userError(() => validateDutyTypeInput({ name: "", code: "KC" })).key).toBe("errors.nameRequired");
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
  test("returns empty string for blank or punctuation-only names", () => {
    expect(suggestDutyTypeCode("", [])).toBe("");
    expect(suggestDutyTypeCode("   ", ["AB"])).toBe("");
    expect(suggestDutyTypeCode("--- / !!!", [])).toBe("");
  });

  test("derives uppercase initials from multi-word names up to 4 characters", () => {
    expect(suggestDutyTypeCode("Kitchen cleanup", [])).toBe("KC");
    expect(suggestDutyTypeCode("Yemekhane Katı", [])).toBe("YK");
    expect(suggestDutyTypeCode("Lavabo Odası", [])).toBe("LO");
    expect(suggestDutyTypeCode("Çay Ocağı", [])).toBe("ÇO");
    expect(suggestDutyTypeCode("Upper Floor Bathroom", [])).toBe("UFB");
    expect(suggestDutyTypeCode("One Two Three Four Five", [])).toBe("OTTF");
    expect(suggestDutyTypeCode("1. Kat Temizlik", [])).toBe("1KT");
  });

  test("derives uppercase 2-character prefix from single-word names (1 char for 1-char words)", () => {
    expect(suggestDutyTypeCode("Abdestlik", [])).toBe("AB");
    expect(suggestDutyTypeCode("Ütü", [])).toBe("ÜT");
    expect(suggestDutyTypeCode("X", [])).toBe("X");
    expect(suggestDutyTypeCode("101", [])).toBe("10");
  });

  test("avoids collisions case-insensitively while staying within 4 characters", () => {
    expect(suggestDutyTypeCode("Kitchen cleanup", ["KC"])).toBe("KC2");
    expect(suggestDutyTypeCode("Kitchen cleanup", ["kc", "KC2"])).toBe("KC3");
    expect(suggestDutyTypeCode("Çay Ocağı", ["ço"])).toBe("ÇO2");
    expect(suggestDutyTypeCode("One Two Three Four", ["OTTF"])).toBe("OTT2");

    const taken = ["OTTF", "OTT2", "OTT3", "OTT4", "OTT5", "OTT6", "OTT7", "OTT8", "OTT9"];
    expect(suggestDutyTypeCode("One Two Three Four", taken)).toBe("OT10");
  });

  test("produces deterministic suggestions on repeated calls", () => {
    const existing = ["AB", "AB2", "KC"];
    expect(suggestDutyTypeCode("Abdestlik", existing)).toBe("AB3");
    expect(suggestDutyTypeCode("Abdestlik", existing)).toBe("AB3");
  });
});

describe("activeDutyTypes", () => {
  test("filters out retired Duty types while keeping display order", () => {
    const list: DutyType[] = [
      { id: 1, name: "Kitchen", code: "KC", description: null, areaId: 1, areaName: "General", position: 1, retiredAt: null },
      { id: 2, name: "Old chore", code: "OC", description: "Retired", areaId: 1, areaName: "General", position: 2, retiredAt: "2026-11-25T10:00:00Z" },
      { id: 3, name: "Hallway", code: "HW", description: "Sweep", areaId: 2, areaName: "Floors", position: 1, retiredAt: null },
    ];
    expect(activeDutyTypes(list).map((d) => d.id)).toEqual([1, 3]);
  });
});

describe("validateDutyAreaInput", () => {
  test("trims leading and trailing whitespace", () => {
    expect(validateDutyAreaInput({ name: "  Kitchen  " })).toEqual({ name: "Kitchen" });
  });

  test("rejects blank or whitespace-only names", () => {
    expect(userError(() => validateDutyAreaInput({ name: "" })).key).toBe("errors.nameRequired");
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

describe("groupByDutyArea", () => {
  const dt = (id: number, areaId: number, areaName: string): DutyType => ({
    id,
    name: `Duty ${id}`,
    code: `D${id}`,
    description: null,
    areaId,
    areaName,
    position: id,
    retiredAt: null,
  });

  test("returns empty groups with showHeaders=false for empty input", () => {
    expect(groupByDutyArea<DutyType>([], (item) => item)).toEqual({
      groups: [],
      showHeaders: false,
    });
  });

  test("sets showHeaders=false when only one area has items", () => {
    const items = [dt(1, 10, "General"), dt(2, 10, "General")];
    const result = groupByDutyArea(items, (item) => item);
    expect(result.showHeaders).toBe(false);
    expect(result.groups).toEqual([
      { areaId: 10, areaName: "General", items },
    ]);
  });

  test("groups items by area in first-seen canonical order and sets showHeaders=true for 2+ areas", () => {
    const k1 = dt(1, 20, "Kitchen");
    const k2 = dt(2, 20, "Kitchen");
    const g1 = dt(3, 10, "General");
    const k3 = dt(4, 20, "Kitchen"); // even if non-contiguous, merges into its area bucket cleanly
    const result = groupByDutyArea(
      [{ row: k1 }, { row: k2 }, { row: g1 }, { row: k3 }],
      (entry) => entry.row,
    );
    expect(result.showHeaders).toBe(true);
    expect(result.groups.map((g) => ({ areaId: g.areaId, areaName: g.areaName, ids: g.items.map((x) => x.row.id) }))).toEqual([
      { areaId: 20, areaName: "Kitchen", ids: [1, 2, 4] },
      { areaId: 10, areaName: "General", ids: [3] },
    ]);
  });
});
