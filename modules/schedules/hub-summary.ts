// Schedules' tile on Home: staff see how many students are at the Facility now (as the board
// counts them) and the Uni plan submissions waiting; a Student account sees its current Block.
import "server-only";
import { hasAppAccess } from "@/lib/access";
import type { HubSummary, ModuleEntry } from "@/modules/registry";
import * as board from "./board";
import { countHeads } from "./board-rooms";
import { getLocations } from "./data";
import * as uniPlan from "./uni-plan";
import { pendingCount } from "./uni-plan-submission";

export const hubSummary: ModuleEntry["hubSummary"] = async (supabase, { t, f }, viewer): Promise<HubSummary> => {
  const at = new Date();

  if (hasAppAccess(viewer.role)) {
    const [nowById, locations, uniPlanMissing, waiting] = await Promise.all([
      board.now(supabase, t, at),
      getLocations(supabase),
      uniPlan.missing(supabase, at),
      pendingCount(supabase),
    ]);
    // The board's own count: students placed by default only because they have no Uni plan are
    // listed apart, not at the Facility.
    const { facility } = countHeads({
      locations,
      students: [...nowById.values()].map((now) => ({
        name: "",
        locationId: now.locationId,
        groupIds: [],
        byDefault: now.block.source === "default",
        uniPlanMissing: uniPlanMissing.has(now.studentId),
      })),
      compare: () => 0,
    });
    const atFacility = t("schedules.hub.atFacility", { count: facility });
    if (!waiting) return { line: atFacility };
    const pending = t("nav.pendingSubmissions", { count: waiting });
    return { line: t("schedules.hub.withWaiting", { atFacility, waiting: pending }), tone: "attention" };
  }

  if (viewer.studentId === null) return null;
  const now = await board.now(supabase, t, at, viewer.studentId);
  if (!now) return null;
  const { label } = now.block;
  return { line: now.endsAt ? t("schedules.hub.nowUntil", { label, time: f.time(now.endsAt) }) : t("schedules.hub.now", { label }) };
};
