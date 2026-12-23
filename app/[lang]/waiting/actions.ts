"use server";

import { refresh } from "next/cache";
import { UserError, guardAction, runAction, str, type ActionState } from "@/lib/action";
import { requireUser } from "@/lib/auth";
import { joinFacilityByCode, leaveFacility } from "@/lib/waiting-room";
import { landingPath } from "@/modules/registry";

/** Joins an active Facility by its 8-character Facility code for an unassigned `pending` User. */
export async function joinFacilityAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase, user } = await requireUser();
    try {
      await joinFacilityByCode(supabase, str(form, "code"), user);
      refresh();
    } catch (e) {
      // If an admin approved/changed the user concurrently, refresh so the page redirects or updates.
      if (e instanceof UserError && e.key === "errors.forbidden") refresh();
      throw e;
    }
  });
}

/** Clears `profiles.facility_id` for a `pending` User so they can switch Facilities. */
export async function leaveFacilityAction(): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireUser();
    try {
      await leaveFacility(supabase);
    } finally {
      refresh();
    }
  });
}

/**
 * Whether the signed-in User now has somewhere to go besides the waiting room (approved, linked, given
 * a Module as a Guest, or their Facility reactivated). The waiting page calls it every 30 seconds and from Check again.
 */
export async function checkAccessAction() {
  return guardAction(async () => {
    const { user } = await requireUser();
    return { approved: landingPath(user) !== "/waiting" };
  });
}
