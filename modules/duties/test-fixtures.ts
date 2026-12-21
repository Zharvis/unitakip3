// Shared test fixtures for Duties' unit and component tests.
import type { DutyType } from "./duty-types-validation";

/** `dutyType` as a Rep: same id, name, code and position, with no Duty area. */
export const asRep = (dutyType: DutyType): DutyType => ({
  ...dutyType,
  kind: "rep",
  areaId: null,
  areaName: null,
  areaPosition: null,
});
