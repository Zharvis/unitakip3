"use server";

import { refresh } from "next/cache";
import { requireStudent } from "@/lib/auth";
import { idArg, runAction, type ActionState } from "@/lib/action";
import {
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
} from "@/lib/notifications-server";

export async function markReadAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    await markNotificationRead(supabase, idArg(id));
    refresh();
  });
}

export async function markUnreadAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    await markNotificationUnread(supabase, idArg(id));
    refresh();
  });
}

export async function markAllReadAction(): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    await markAllNotificationsRead(supabase);
    refresh();
  });
}
