// Shared Server Action helpers for Staff and Student inbox & notification settings routes.
// Not a `"use server"` module itself — each shell's `actions.ts` passes its own access guard
// (`requireStaff` / `requireStudent`) into these helpers.
import "server-only";
import { refresh } from "next/cache";
import { idArg, runAction, UserError, type ActionState } from "@/lib/action";
import { isLocale } from "@/lib/i18n/config";
import { kindMatchesShell, type Shell } from "@/lib/module-manifest";
import {
  deletePushSubscription,
  hasPushSubscription,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  setNotificationPreference,
  upsertPushSubscription,
} from "@/lib/notifications-server";
import type { Supabase } from "@/lib/supabase";
import { notifications } from "@/modules/registry";

export type SaveSubscriptionInput = {
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: string;
};

export type TogglePreferenceInput = {
  module: string;
  kind: string;
  pushEnabled: boolean;
};

type RequireSupabase = () => Promise<{ supabase: Supabase }>;
type RequireUserSession = () => Promise<{ supabase: Supabase; userId: string }>;

export function runMarkRead(requireSupabase: RequireSupabase, id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSupabase();
    await markNotificationRead(supabase, idArg(id));
    refresh();
  });
}

export function runMarkUnread(requireSupabase: RequireSupabase, id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSupabase();
    await markNotificationUnread(supabase, idArg(id));
    refresh();
  });
}

export function runMarkAllRead(requireSupabase: RequireSupabase): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSupabase();
    await markAllNotificationsRead(supabase);
    refresh();
  });
}

export function runSaveSubscription(
  requireSupabase: RequireSupabase,
  input: SaveSubscriptionInput,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSupabase();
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

export function runDeleteSubscription(
  requireSupabase: RequireSupabase,
  endpoint: string,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSupabase();
    const trimmed = endpoint.trim();
    if (!trimmed) return;
    await deletePushSubscription(supabase, trimmed);
  });
}

export async function runCheckSubscription(
  requireSupabase: RequireSupabase,
  endpoint: string,
): Promise<boolean> {
  const trimmed = endpoint.trim();
  if (!trimmed) return false;
  const { supabase } = await requireSupabase();
  return hasPushSubscription(supabase, trimmed);
}

export function runTogglePreference(
  requireSession: RequireUserSession,
  shell: Shell,
  input: TogglePreferenceInput,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase, userId } = await requireSession();
    const meta = notifications.get(input.module, input.kind);
    if (!meta || !kindMatchesShell(meta.shell, shell)) {
      throw new UserError("errors.generic");
    }
    await setNotificationPreference(supabase, userId, {
      module: meta.module,
      kind: meta.id,
      pushEnabled: Boolean(input.pushEnabled),
    });
  });
}
