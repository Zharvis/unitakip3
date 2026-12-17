"use server";

import { refresh } from "next/cache";
import { guardAction } from "@/lib/action";
import { requireSystemAdmin } from "@/lib/auth";
import type { Message } from "@/lib/i18n/core";
import * as system from "@/lib/system";

/** Promotes an unassigned `pending` User to `system_admin` (`system_admin` only). */
export async function promoteSystemAdminAction(userId: string): Promise<{ error?: Message }> {
  return guardAction(async () => {
    const { supabase, user } = await requireSystemAdmin();
    await system.setSystemAdminRole(supabase, userId, true, user.id);
    refresh();
  });
}

/** Demotes another `system_admin` back to unassigned `pending` (`system_admin` only). */
export async function demoteSystemAdminAction(userId: string): Promise<{ error?: Message }> {
  return guardAction(async () => {
    const { supabase, user } = await requireSystemAdmin();
    await system.setSystemAdminRole(supabase, userId, false, user.id);
    refresh();
  });
}

/** Permanently deletes an unassigned `pending` User (`system_admin` only). */
export async function deleteUnassignedPendingAction(userId: string): Promise<{ error?: Message }> {
  return guardAction(async () => {
    const { supabase } = await requireSystemAdmin();
    await system.deleteUnassignedPendingUser(supabase, userId);
    refresh();
  });
}
