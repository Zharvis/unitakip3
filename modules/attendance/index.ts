// Attendance's published entry (ADR 0004): the only part of the Module that code outside it
// imports. For now it holds what the Core's pages read of Attendance through the Module registry
// (its registry entry, Settings section included). Attendance's own code and pages use its
// internals directly.
import "server-only";

export { registryEntry } from "./registry-entry";
