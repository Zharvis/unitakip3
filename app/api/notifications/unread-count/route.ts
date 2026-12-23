import { getSupabase } from "@/lib/auth";
import { unreadCountResponse } from "@/lib/notifications-server";

/**
 * Returns the signed-in active staff member's, Student account's or Guest's current unread Notification count.
 * Access is enforced in the server-only DAL (`unreadCountResponse` -> `resolveActiveViewer`).
 */
export async function GET() {
  return unreadCountResponse(await getSupabase());
}
