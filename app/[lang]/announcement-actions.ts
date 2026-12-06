"use server";

// Announcement actions every signed-in User may take, in any shell. Staff's posting, editing and
// removing live with the Staff inbox (`app/[lang]/(staff)/(core)/inbox/actions.ts`).
import { refresh } from "next/cache";
import { idArg, runAction, type ActionState } from "@/lib/action";
import { dismissAnnouncement } from "@/lib/announcements-server";
import { requireActiveUser } from "@/lib/auth";

/**
 * Dismisses a pinned Announcement for the signed-in User only, wherever it is pinned for them (a
 * Student account's Home and inbox).
 */
export async function dismissAnnouncementAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireActiveUser();
    await dismissAnnouncement(supabase, idArg(id));
    refresh();
  });
}
