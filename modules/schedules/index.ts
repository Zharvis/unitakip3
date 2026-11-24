// Schedules' published entry (ADR 0004): the only part of the Module that code outside it imports.
// It holds the board-read module and what the Core's pages read of Schedules through the Module
// registry (its registry entry, Settings section included). Schedules' own code and pages use its
// internals directly.
import "server-only";

export * as board from "./board";
export { registryEntry } from "./registry-entry";
