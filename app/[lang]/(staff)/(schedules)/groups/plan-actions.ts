"use server";

import { refresh } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { UserError, runAction, type ActionState } from "@/lib/action";
import type { PlanEntry, PlanEntryChange } from "@/modules/schedules/plan-entry";
import * as groupPlan from "@/modules/schedules/group-plan";

// Schedules' actions on a Group or Club's weekly plan and its Archived plans. The Core actions on
// the Group itself (create, rename, delete, members) are in ./actions.

// Called by PlanEditor with typed arguments (the owner bound on the page). Arguments come from the
// client, so they are validated again here. Group and Club plans share these: both are rows of
// group_schedule_entries.

export async function addGroupEntries(
  groupId: number,
  entries: PlanEntry[],
  locationId: number | null,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.add(supabase, groupId, entries, locationId);
    refresh();
  });
}

export async function updateGroupEntry(id: number, entry: PlanEntry, locationId: number | null): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.update(supabase, id, entry, locationId);
    refresh();
  });
}

export async function updateGroupEntries(
  ids: number[],
  change: PlanEntryChange,
  locationId: number | null,
): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.updateEach(supabase, ids, change, locationId);
    refresh();
  });
}

export async function deleteGroupEntries(ids: number[]): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.remove(supabase, ids);
    refresh();
  });
}

// Archived plan names go to the module untrimmed: modules/schedules/archive-name.ts trims them by
// the same rule as the database.

export async function archiveGroupPlan(groupId: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.archive(supabase, groupId, form.get("name"));
    refresh();
  });
}

export async function activateArchivedPlan(archiveId: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    try {
      await groupPlan.activate(supabase, archiveId, {
        replaceActive: form.get("replace_active") === "on",
        outgoingName: form.get("outgoing_name"),
      });
    } catch (e) {
      // The page showed an empty active plan that has entries now: show it as it is, so activating
      // again offers the outgoing-name prompt.
      if (e instanceof UserError && e.key === "errors.activePlanHasEntries") refresh();
      throw e;
    }
    refresh();
  });
}

export async function renameArchivedPlan(archiveId: number, _p: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.renameArchive(supabase, archiveId, form.get("name"));
    refresh();
  });
}

export async function deleteArchivedPlan(archiveId: number): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireStaff();
    await groupPlan.deleteArchive(supabase, archiveId);
    refresh();
  });
}
