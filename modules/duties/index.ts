// Duties' published entry (ADR 0004): the only part of the Module that code outside it imports.
import "server-only";

export { registryEntry } from "./registry-entry";
