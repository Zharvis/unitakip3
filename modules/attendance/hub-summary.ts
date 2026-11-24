// Attendance's tile on Home, for staff only: a Student account (or anyone without access) gets
// null, which hides the tile. Until the Roll call tile lands (#109) staff see a placeholder line.
import "server-only";
import { hasAppAccess } from "@/lib/access";
import type { HubSummary, ModuleEntry } from "@/modules/registry";

export const hubSummary: ModuleEntry["hubSummary"] = async (_supabase, { t }, viewer): Promise<HubSummary> =>
  hasAppAccess(viewer.role) ? { line: t("attendance.hub.placeholder") } : null;
