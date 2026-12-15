import { getSupabase } from "@/lib/auth";
import { rollCallPollResponse } from "@/modules/attendance/poll-server";

/**
 * An open Roll call page's poll (`modules/attendance/poll.ts`): the Roll call alone, as JSON. In
 * Attendance's route group so it may use the Module's internals; under /api so the proxy leaves
 * it alone and a signed-out caller gets a 401, not a redirect to /login. Access is checked in the
 * server-only data layer (`rollCallPollResponse`), as on the page.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/attendance/roll-calls/[id]">) {
  return rollCallPollResponse(await getSupabase(), (await ctx.params).id);
}
