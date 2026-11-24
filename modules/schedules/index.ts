// Schedules' published entry (ADR 0004): the only part of the Module that code outside it imports.
// It holds the board-read module and what the Core's pages (the staff shell, Settings) read and
// change of Schedules. Schedules' own code and pages use its internals directly.
import "server-only";

export * as board from "./board";
export * as holiday from "./holiday";
export * as season from "./season";
export * as uniPlan from "./uni-plan";
export { getLocations, getSeasons, getSettings } from "./data";
export { currentAndUpcoming, holidayPeriodLabel, type HolidayPeriod } from "./holiday-period";
export { pendingCount } from "./uni-plan-submission";
export { registryEntry } from "./registry-entry";
