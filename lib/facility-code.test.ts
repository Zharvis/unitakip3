import { describe, expect, test } from "vitest";
import {
  FACILITY_CODE_RE,
  formatFacilityCode,
  isValidFacilityCode,
  normalizeFacilityCode,
  parseFacilityCode,
} from "@/lib/facility-code";

describe("normalizeFacilityCode", () => {
  test.each([
    { raw: "K9X2M8P4", expected: "K9X2M8P4" },
    { raw: "k9x2m8p4", expected: "K9X2M8P4" },
    { raw: "k9x2 m8p4", expected: "K9X2M8P4" },
    { raw: "K9X2-M8P4", expected: "K9X2M8P4" },
    { raw: "  k9x2 - m8p4 \t\n", expected: "K9X2M8P4" },
    { raw: "k9-x2 m8-p4", expected: "K9X2M8P4" },
    { raw: "   ", expected: "" },
  ])("normalizes $raw -> $expected", ({ raw, expected }) => {
    expect(normalizeFacilityCode(raw)).toBe(expected);
  });
});

describe("isValidFacilityCode & parseFacilityCode", () => {
  test.each([
    { raw: "01234567", valid: true, parsed: "01234567" },
    { raw: "ABCDEFGH", valid: true, parsed: "ABCDEFGH" },
    { raw: "JKMNPQRS", valid: true, parsed: "JKMNPQRS" },
    { raw: "TVWXYZ09", valid: true, parsed: "TVWXYZ09" },
    { raw: "k9x2-m8p4", valid: true, parsed: "K9X2M8P4" },
    { raw: " k9x2 m8p4 ", valid: true, parsed: "K9X2M8P4" },
    { raw: "I9X2M8P4", valid: false, parsed: null },
    { raw: "L9X2M8P4", valid: false, parsed: null },
    { raw: "O9X2M8P4", valid: false, parsed: null },
    { raw: "U9X2M8P4", valid: false, parsed: null },
    { raw: "K9X2M8P", valid: false, parsed: null },
    { raw: "K9X2M8P4Z", valid: false, parsed: null },
    { raw: "K9X2_M8P", valid: false, parsed: null },
    { raw: "", valid: false, parsed: null },
  ])("validates $raw -> $valid", ({ raw, valid, parsed }) => {
    expect(isValidFacilityCode(raw)).toBe(valid);
    expect(parseFacilityCode(raw)).toBe(parsed);
    expect(FACILITY_CODE_RE.test(normalizeFacilityCode(raw))).toBe(valid);
  });
});

describe("formatFacilityCode", () => {
  test.each([
    { raw: "K9X2M8P4", expected: "K9X2-M8P4" },
    { raw: "k9x2m8p4", expected: "K9X2-M8P4" },
    { raw: " k9x2 - m8p4 ", expected: "K9X2-M8P4" },
    { raw: "abc", expected: "ABC" },
    { raw: "", expected: "" },
  ])("formats $raw -> $expected", ({ raw, expected }) => {
    expect(formatFacilityCode(raw)).toBe(expected);
  });
});
