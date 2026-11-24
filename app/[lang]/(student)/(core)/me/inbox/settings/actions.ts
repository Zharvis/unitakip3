"use server";

import { requireStudent } from "@/lib/auth";
import { runAction, UserError, type ActionState } from "@/lib/action";
import { isLocale } from "@/lib/i18n/config";
import {
  deletePushSubscription,
  hasPushSubscription,
  setNotificationPreference,
  upsertPushSubscription,
} from "@/lib/notifications-server";
import { notifications } from "@/modules/registry";

export async function saveSubscriptionAction(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: string;
}): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    const endpoint = input.endpoint.trim();
    const p256dh = input.p256dh.trim();
    const auth = input.auth.trim();
    if (!endpoint || !p256dh || !auth || !isLocale(input.locale)) {
      throw new UserError("errors.generic");
    }
    await upsertPushSubscription(supabase, {
      endpoint,
      p256dh,
      auth,
      locale: input.locale,
    });
  });
}

export async function deleteSubscriptionAction(endpoint: string): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    const trimmed = endpoint.trim();
    if (!trimmed) return;
    await deletePushSubscription(supabase, trimmed);
  });
}

export async function checkSubscriptionAction(endpoint: string): Promise<boolean> {
  const trimmed = endpoint.trim();
  if (!trimmed) return false;
  const { supabase } = await requireStudent();
  return hasPushSubscription(supabase, trimmed);
}

export async function togglePreferenceAction(input: {
  module: string;
  kind: string;
  pushEnabled: boolean;
}): Promise<ActionState> {
  return runAction(async () => {
    const { supabase, user } = await requireStudent();
    const meta = notifications.get(input.module, input.kind);
    if (!meta || meta.shell !== "student") {
      throw new UserError("errors.generic");
    }
    await setNotificationPreference(supabase, user.id, {
      module: meta.module,
      kind: meta.id,
      pushEnabled: Boolean(input.pushEnabled),
    });
  });
}
