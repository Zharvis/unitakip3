"use server";

import { refresh } from "next/cache";
import { hasAppAccess } from "@/lib/access";
import { idArg, runAction, type ActionState } from "@/lib/action";
import { announcementSettleKey } from "@/lib/announcements";
import { requireActiveUser } from "@/lib/auth";
import type { Message } from "@/lib/i18n/core";
import { isSupportedLocale } from "@/lib/i18n/load";
import type { Shell } from "@/lib/module-manifest";
import {
  deletePushSubscription,
  hasPushSubscription,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  markReadBySettleKeys,
  setNotificationPreference,
  syncPushSubscriptionLocale,
  upsertPushSubscription,
  type NotificationPreferenceInput,
  type PushSubscriptionInput,
} from "@/lib/notifications-server";
import { notifications } from "@/modules/registry";

export async function markReadAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    await markNotificationRead(supabase, idArg(id));
    refresh();
  });
}

export async function markUnreadAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    await markNotificationUnread(supabase, idArg(id));
    refresh();
  });
}

/** Marks the viewer's Notifications for the Announcements `ids` read: they have just seen them pinned in the inbox. */
export async function markAnnouncementsSeenAction(ids: number[]): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    const keys = ids.slice(0, 100).map((id) => announcementSettleKey(idArg(id)));
    if ((await markReadBySettleKeys(supabase, keys)) > 0) refresh();
  });
}

export async function markAllReadAction(): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    await markAllNotificationsRead(supabase);
    refresh();
  });
}

export async function saveSubscriptionAction(input: PushSubscriptionInput): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    await upsertPushSubscription(supabase, input);
  });
}

export async function deleteSubscriptionAction(endpoint: string): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    await deletePushSubscription(supabase, endpoint);
  });
}

export async function checkSubscriptionAction(endpoint: string): Promise<{ owned: boolean; error?: Message }> {
  if (!endpoint.trim()) return { owned: false };
  try {
    const { supabase } = await requireActiveUser();
    return { owned: await hasPushSubscription(supabase, endpoint) };
  } catch (e) {
    // Let Next.js redirect() errors propagate; not owned for waiting-room / forbidden accounts.
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { owned: false };
  }
}

export async function togglePreferenceAction(
  input: NotificationPreferenceInput,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase, user } = await requireActiveUser();
    const shell: Shell = hasAppAccess(user.role) ? "staff" : "student";
    await setNotificationPreference(supabase, user.id, input, { catalog: notifications, shell });
  });
}

/**
 * Silently updates the stored `locale` for this device's push subscription when it differs.
 * Called on shell mount and when the User changes UI language.
 */
export async function syncPushLocaleAction(endpoint: string, locale: string): Promise<ActionState> {
  if (!endpoint.trim() || !isSupportedLocale(locale)) return null;
  try {
    const { supabase } = await requireActiveUser();
    await syncPushSubscriptionLocale(supabase, endpoint, locale);
  } catch {
    // Silent background sync: ignore unauthenticated/waiting-room or transient failures.
  }
  return null;
}
