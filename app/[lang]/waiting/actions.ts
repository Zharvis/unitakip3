"use server";

import { refresh } from "next/cache";
import { UserError, runAction, str, type ActionState } from "@/lib/action";
import { requireUser } from "@/lib/auth";
import { joinFacilityByCode, leaveFacility } from "@/lib/waiting-room";

/** Joins an active Facility by its 8-character Facility code for an unassigned `pending` User. */
export async function joinFacilityAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireUser();
    try {
      await joinFacilityByCode(supabase, str(form, "code"));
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
