import type { NextRequest } from "next/server";
import { cronNotificationsResponse } from "@/lib/notifications-cron";
import { notifications } from "@/modules/registry";

/**
 * Claims due scheduled Notifications (`send_at <= now()`), resolves their audiences at delivery
 * time into inbox rows, dispatches Web Push for each recipient, and settles unread Notifications
 * belonging to expired Announcements.
 * Invoked every 5 minutes by Supabase Cron (`pg_cron` + `pg_net`) with `Authorization: Bearer <CRON_SECRET>`.
 */
export async function POST(request: NextRequest) {
  return cronNotificationsResponse(request, (mod, kind) => notifications.get(mod, kind));
}
