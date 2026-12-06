"use server";

// Announcement actions a Student account takes, wherever its pinned Announcements show (its Home
// and inbox). Staff's posting, editing and removing live with the Staff inbox
// (`app/[lang]/(staff)/(core)/inbox/actions.ts`). In lib/ so Core components can pass it on
// (ADR 0004: components never import from app/).
import { refresh } from "next/cache";
import { idArg, runAction, type ActionState } from "@/lib/action";
import { dismissAnnouncement } from "@/lib/announcements-server";
import { requireStudent } from "@/lib/auth";

/**
 * Dismisses a pinned Announcement for the signed-in Student account only, wherever it is pinned for
 * it (its Home and inbox). Only Student accounts dismiss (docs/CONTEXT.md, "Announcement").
 */
export async function dismissAnnouncementAction(id: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStudent();
    await dismissAnnouncement(supabase, idArg(id));
    refresh();
  });
}
