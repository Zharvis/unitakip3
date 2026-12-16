"use server";

import { refresh } from "next/cache";
import { errorToMessage, idField, runAction, str, type ActionState } from "@/lib/action";
import { requireSystemAdmin } from "@/lib/auth";
import type { Message } from "@/lib/i18n/core";
import * as system from "@/lib/system";

/** Renames a Facility (`system_admin` only). */
export async function renameFacilityAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireSystemAdmin();
    await system.renameFacility(supabase, idField(form, "id"), str(form, "name"));
    refresh();
  });
}

/** Activates or deactivates a Facility without deleting any data (`system_admin` only). */
export async function setFacilityActiveAction(
  facilityId: number,
  isActive: boolean,
): Promise<{ error?: Message }> {
  try {
    const { supabase } = await requireSystemAdmin();
    await system.setFacilityActive(supabase, facilityId, isActive);
    refresh();
    return {};
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { error: errorToMessage(e) };
  }
}

/** Rotates a Facility's join code without modifying existing Users (`system_admin` only). */
export async function regenerateFacilityCodeAction(
  facilityId: number,
): Promise<{ code?: string; error?: Message }> {
  try {
    const { supabase } = await requireSystemAdmin();
    const code = await system.regenerateFacilityCode(supabase, facilityId);
    refresh();
    return { code };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { error: errorToMessage(e) };
  }
}

/** Promotes, demotes, or removes a pending User inside a Facility (`system_admin` only). */
export async function setFacilityUserRoleAction(
  facilityId: number,
  userId: string,
  action: system.FacilityUserAction,
): Promise<{ error?: Message }> {
  try {
    const { supabase } = await requireSystemAdmin();
    await system.setFacilityUserRole(supabase, facilityId, userId, action);
    refresh();
    return {};
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { error: errorToMessage(e) };
  }
}
