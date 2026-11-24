"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { idArg, runAction, type ActionState } from "@/lib/action";
import {
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
} from "@/lib/notifications-server";

export async function markReadAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await markNotificationRead(supabase, idArg(id));
    refresh();
  });
}

export async function markUnreadAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await markNotificationUnread(supabase, idArg(id));
    refresh();
  });
}

export async function markAllReadAction(): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await markAllNotificationsRead(supabase);
    refresh();
  });
}
