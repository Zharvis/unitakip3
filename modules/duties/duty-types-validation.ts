// Pure, client-safe types, bounds, code suggestion, and validation for Duty types (Spec #134, #147).
import { UserError } from "@/lib/action";

export const DUTY_AREA_NAME_MAX = 120;
export const DUTY_TYPE_NAME_MAX = 120;
export const DUTY_TYPE_CODE_MAX = 4;
export const DUTY_TYPE_DESCRIPTION_MAX = 1000;

const CODE_PATTERN = /^[\p{L}\p{N}]+$/u;
const WORD_PATTERN = /[\p{L}\p{N}]+/gu;

/** One visual section for organizing Duty types in Settings and staff Duties views. */
export type DutyArea = {
  id: number;
  name: string;
  position: number;
  isDefault: boolean;
};

export type DutyAreaInput = {
  name: string;
};

export type ValidatedDutyAreaInput = {
  name: string;
};

/**
 * A Duty type's kind, fixed at creation: a rotating chore (`duty`) in a Duty area, or a Rep
 * (`rep`, "Başkan"), a standing responsibility with no Duty area that fairness never hands out
 * (ADR 0020).
 */
export type DutyKind = "duty" | "rep";

/** Reads a stored or submitted kind as a Duty kind: anything but `rep` reads as a Duty. */
export const toDutyKind = (kind: unknown): DutyKind => (kind === "rep" ? "rep" : "duty");

/**
 * One entry of the Duty types catalog. A retired one (`retiredAt` set) is kept for archives and
 * History. A Rep (`kind: "rep"`) has no Duty area: its area fields are null.
 */
export type DutyType = {
  id: number;
  name: string;
  code: string;
  description: string | null;
  kind: DutyKind;
  areaId: number | null;
  areaName: string | null;
  /** The Duty area's position, so any subset of Duty types sorts canonically (see duty-order.ts). */
  areaPosition: number | null;
  /** Position within the Duty area (among Reps for a Rep), not across the catalog. */
  position: number;
  retiredAt: string | null;
};

export type DutyTypeInput = {
  name: string;
  code: string;
  description?: string | null;
  /** Only read when adding: the kind can't change afterwards. Defaults to `duty`. */
  kind?: DutyKind;
  /** Ignored for a Rep. */
  areaId?: number;
};

export type ValidatedDutyTypeInput = {
  name: string;
  code: string;
  description: string | null;
};

export type AffectedDutyStudent = {
  studentId: number;
  dutyTypeIds: number[];
  dutyNames: string[];
};

export type RetireDutyTypeResult = {
  activeCleared: number;
  draftCleared: number;
  affectedStudents: AffectedDutyStudent[];
};

export type DutyTypeAssignmentCounts = Record<number, { active: number; draft: number }>;

/** The Duty types active planning offers: non-retired entries, in display order. */
export const activeDutyTypes = (list: readonly DutyType[]): DutyType[] =>
  list.filter((entry) => entry.retiredAt === null);

/** True for a Rep, which rotates nowhere: no fairness, Fairness tally, **+** or gap. */
export const isRep = (entry: Pick<DutyType, "kind">): boolean => entry.kind === "rep";

/**
 * The Duty types that rotate: active Duties, Reps left out. Fairness (per-Duty **+**, Fair-assign),
 * the Fairness tally and Coverage's gap counts read only these.
 */
export const rotatingDutyTypes = (list: readonly DutyType[]): DutyType[] =>
  list.filter((entry) => entry.retiredAt === null && !isRep(entry));

/** True when `dutyTypeId` names one of `list`'s rotating Duty types (an active Duty, not a Rep). */
export const isRotatingDutyType = (list: readonly DutyType[], dutyTypeId: number): boolean =>
  rotatingDutyTypes(list).some((d) => d.id === dutyTypeId);

/** Normalises and validates a Duty area's name (1–120 trimmed characters). */
export function validateDutyAreaInput(input: DutyAreaInput): ValidatedDutyAreaInput {
  const name = input.name.replace(/\r\n?/g, "\n").trim();
  if (name.length === 0) {
    throw new UserError("errors.nameRequired");
  }
  if (name.length > DUTY_AREA_NAME_MAX) {
    throw new UserError("duties.errors.nameTooLong", { max: DUTY_AREA_NAME_MAX });
  }
  return { name };
}

/**
 * Normalises and validates a Duty type's short code: 1–4 trimmed uppercase Unicode letters or
 * digits with no whitespace or symbols.
 */
export function validateDutyTypeCode(raw: string): string {
  const code = raw.normalize("NFC").trim().toUpperCase();
  if (code.length === 0) {
    throw new UserError("duties.errors.codeRequired");
  }
  if (!CODE_PATTERN.test(code)) {
    throw new UserError("duties.errors.codeInvalid");
  }
  if ([...code].length > DUTY_TYPE_CODE_MAX) {
    throw new UserError("duties.errors.codeTooLong", { max: DUTY_TYPE_CODE_MAX });
  }
  return code;
}

/**
 * Deterministically suggests a 1–4 character uppercase alphanumeric code from a Duty type's name
 * (multi-word initials up to 4 characters, or a 2-character single-word prefix), appending or
 * incrementing a numeric suffix on case-insensitive collision with `existingCodes`.
 */
export function suggestDutyTypeCode(name: string, existingCodes: readonly string[]): string {
  const words = name.normalize("NFC").match(WORD_PATTERN) ?? [];
  if (words.length === 0) return "";

  const upperWords = words.map((word) => [...word.toUpperCase()]);
  const baseChars =
    upperWords.length >= 2
      ? upperWords.slice(0, DUTY_TYPE_CODE_MAX).map((chars) => chars[0])
      : upperWords[0].slice(0, 2);

  const taken = new Set(existingCodes.map((code) => code.normalize("NFC").trim().toUpperCase()));
  const base = baseChars.join("");
  if (!taken.has(base)) return base;

  for (let n = 2; n < 10_000; n += 1) {
    const suffix = String(n);
    const prefixLen = Math.max(0, DUTY_TYPE_CODE_MAX - suffix.length);
    const candidate = `${baseChars.slice(0, prefixLen).join("")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}

/**
 * Normalises and validates a Duty type's name (1–120 trimmed characters), short code (1–4
 * uppercase alphanumeric characters), and optional plain-text instructions (up to 1,000 trimmed
 * characters, line breaks preserved).
 */
export function validateDutyTypeInput(input: DutyTypeInput): ValidatedDutyTypeInput {
  const name = input.name.replace(/\r\n?/g, "\n").trim();
  if (name.length === 0) {
    throw new UserError("errors.nameRequired");
  }
  if (name.length > DUTY_TYPE_NAME_MAX) {
    throw new UserError("duties.errors.nameTooLong", { max: DUTY_TYPE_NAME_MAX });
  }

  const code = validateDutyTypeCode(input.code);

  const rawDescription = input.description ?? null;
  if (rawDescription === null) {
    return { name, code, description: null };
  }

  const normalized = rawDescription.replace(/\r\n?/g, "\n").trim();
  if (normalized.length === 0) {
    return { name, code, description: null };
  }
  if (normalized.length > DUTY_TYPE_DESCRIPTION_MAX) {
    throw new UserError("duties.errors.descriptionTooLong", { max: DUTY_TYPE_DESCRIPTION_MAX });
  }

  return { name, code, description: normalized };
}
