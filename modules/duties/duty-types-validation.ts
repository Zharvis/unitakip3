// Pure, client-safe types, bounds, and validation for Duty types (Spec #134, Ticket #135).
import { UserError } from "@/lib/action";

export const DUTY_TYPE_NAME_MAX = 120;
export const DUTY_TYPE_DESCRIPTION_MAX = 1000;

/** One entry of the Duty types catalog. A retired one (`retiredAt` set) is kept for archives and History. */
export type DutyType = {
  id: number;
  name: string;
  description: string | null;
  position: number;
  retiredAt: string | null;
};

export type DutyTypeInput = {
  name: string;
  description?: string | null;
};

export type ValidatedDutyTypeInput = {
  name: string;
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

/**
 * Normalises and validates a Duty type's name (1–120 trimmed characters) and optional plain-text
 * instructions (up to 1,000 trimmed characters, line breaks preserved).
 */
export function validateDutyTypeInput(input: DutyTypeInput): ValidatedDutyTypeInput {
  const name = input.name.replace(/\r\n?/g, "\n").trim();
  if (name.length === 0) {
    throw new UserError("errors.nameRequired");
  }
  if (name.length > DUTY_TYPE_NAME_MAX) {
    throw new UserError("duties.errors.nameTooLong", { max: DUTY_TYPE_NAME_MAX });
  }

  const rawDescription = input.description ?? null;
  if (rawDescription === null) {
    return { name, description: null };
  }

  const normalized = rawDescription.replace(/\r\n?/g, "\n").trim();
  if (normalized.length === 0) {
    return { name, description: null };
  }
  if (normalized.length > DUTY_TYPE_DESCRIPTION_MAX) {
    throw new UserError("duties.errors.descriptionTooLong", { max: DUTY_TYPE_DESCRIPTION_MAX });
  }

  return { name, description: normalized };
}
