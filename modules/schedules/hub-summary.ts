// Schedules' tile on Home: staff see how many students are at the Facility now (as the board
// counts them) and the Uni plan submissions waiting; a Student account sees its current Block.
import "server-only";
import { hasAppAccess } from "@/lib/access";
import type { HubSummary, ModuleEntry } from "@/modules/registry";
import * as board from "./board";
import { pendingCount } from "./uni-plan-submission";

export const hubSummary: ModuleEntry["hubSummary"] = async (supabase, { t, f }, viewer): Promise<HubSummary> => {
  const at = new Date();

  if (hasAppAccess(viewer.role)) {
    // The board's own count: students placed by default only because they have no Uni plan are
    // listed apart, not at the Facility.
    const [{ facility }, waiting] = await Promise.all([board.headcount(supabase, t, at), pendingCount(supabase)]);
    const atFacility = t("schedules.hub.atFacility", { count: facility });
    if (!waiting) return { line: atFacility };
    const pending = t("nav.pendingSubmissions", { count: waiting });
    return {
      line: t("schedules.hub.withWaiting", { atFacility, waiting: pending }),
      tone: "attention",
      // The one way to the list of all waiting submissions; each is also on its student's page.
      links: [{ label: t("submissions.allLink"), href: "/submissions" }],
    };
  }

  if (viewer.studentId === null) return null;
  const now = await board.now(supabase, t, at, viewer.studentId);
  if (!now) return null;
  const { label } = now.block;
  return { line: now.endsAt ? t("schedules.hub.nowUntil", { label, time: f.time(now.endsAt) }) : t("schedules.hub.now", { label }) };
};
