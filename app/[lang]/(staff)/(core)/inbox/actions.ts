"use server";

import { requireStaff } from "@/lib/auth";
import type { ActionState } from "@/lib/action";
import { runMarkAllRead, runMarkRead, runMarkUnread } from "@/app/[lang]/inbox-action-helpers";

export async function markReadAction(id: number): Promise<ActionState> {
  return runMarkRead(requireStaff, id);
}

export async function markUnreadAction(id: number): Promise<ActionState> {
  return runMarkUnread(requireStaff, id);
}

export async function markAllReadAction(): Promise<ActionState> {
  return runMarkAllRead(requireStaff);
}
