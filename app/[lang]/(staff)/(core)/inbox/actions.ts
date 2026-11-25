"use server";

import { refresh, revalidatePath } from "next/cache";
import { idField, optIdField, optStr, runAction, str, type ActionState } from "@/lib/action";
import {
  createAnnouncement,
  deleteAnnouncement,
  updateAnnouncement,
} from "@/lib/announcements-server";
import { requireStaff } from "@/lib/auth";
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

export async function createAnnouncementAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const audienceType = str(form, "audience_type");
    const groupId = audienceType === "group" ? optIdField(form, "group_id") : null;

    await createAnnouncement(supabase, {
      title: String(form.get("title") ?? ""),
      body: String(form.get("body") ?? ""),
      audienceType,
      groupId,
      showUntil: optStr(form, "show_until"),
    });

    revalidatePath("/[lang]/(staff)/(core)/inbox", "page");
    revalidatePath("/[lang]/(student)/(core)/me/inbox", "page");
    refresh();
  });
}

export async function updateAnnouncementAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const id = idField(form, "id");

    await updateAnnouncement(supabase, id, {
      title: String(form.get("title") ?? ""),
      body: String(form.get("body") ?? ""),
      showUntil: optStr(form, "show_until"),
    });

    revalidatePath("/[lang]/(staff)/(core)/inbox", "page");
    revalidatePath("/[lang]/(student)/(core)/me/inbox", "page");
    refresh();
  });
}

export async function deleteAnnouncementAction(
  _prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    const id = idField(form, "id");

    await deleteAnnouncement(supabase, id);

    revalidatePath("/[lang]/(staff)/(core)/inbox", "page");
    revalidatePath("/[lang]/(student)/(core)/me/inbox", "page");
    refresh();
  });
}
