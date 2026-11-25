"use server";

import { requireActiveUser } from "@/lib/auth";
import { isLocale } from "@/lib/i18n/config";
import { syncPushSubscriptionLocale } from "@/lib/notifications-server";

/**
 * Silently updates the stored `locale` for this device's push subscription when it differs.
 * Called on shell mount and when the User changes UI language.
 */
export async function syncPushLocaleAction(endpoint: string, locale: string): Promise<void> {
  const trimmed = endpoint.trim();
  if (!trimmed || !isLocale(locale)) return;
  try {
    const { supabase } = await requireActiveUser();
    await syncPushSubscriptionLocale(supabase, trimmed, locale);
  } catch {
    // Silent background sync: ignore unauthenticated/waiting-room or transient failures.
  }
}
