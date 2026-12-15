import { getSupabase } from "@/lib/auth";
import { searchIndexResponse } from "@/lib/search-index-server";

/**
 * The staff search palette's index (`SearchIndex` in `lib/search.ts`): the active Students and the
 * Groups and Clubs, fetched when the palette opens. Under /api so the proxy leaves it alone and a
 * signed-out caller gets a 401, not a redirect to /login. Access is enforced in the server-only
 * data layer (`searchIndexResponse` -> `resolveStaffAccess`).
 */
export async function GET() {
  return searchIndexResponse(await getSupabase());
}
