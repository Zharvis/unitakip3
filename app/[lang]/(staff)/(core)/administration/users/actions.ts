"use server";

import { refresh } from "next/cache";
import { requireFacilityAdmin } from "@/lib/auth";
import { errorToMessage, runAction } from "@/lib/action";
import * as users from "@/lib/users";
import { guestModules } from "@/modules/registry";
import type { Message } from "@/lib/i18n/core";

export type RolesResult = { done: string[]; error?: Message };

/**
 * Applies role changes in order: approving one person or a batch, a role edit, removing access, and
 * undoing any of those. Stops at the first change that fails and reports which ones went through,
 * so the console can offer undo for exactly those.
 */
export async function setRoles(changes: unknown): Promise<RolesResult> {
  const done: string[] = [];
  try {
    const { supabase, staff } = await requireFacilityAdmin();
    const res = await users.setRoles(
      supabase,
      staff.id,
      changes,
      guestModules.map((m) => m.id),
    );
    done.push(...res.done);
    return res.error ? { done, error: errorToMessage(res.error) } : { done };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { done, error: errorToMessage(e) };
  } finally {
    if (done.length > 0) refresh();
  }
}

export type RollCallTakerResult = { error?: Message };

/** Grants (`on`) or withdraws Roll call taker on a Student account (ADR 0008). */
export async function setRollCallTaker(id: unknown, on: unknown): Promise<RollCallTakerResult> {
  const res = await runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    try {
      await users.setRollCallTaker(supabase, id, on);
    } finally {
      refresh();
    }
  });
  return res?.error ? { error: res.error } : {};
}

export type GuestNameResult = { error?: Message };

/** Corrects a Guest's name. */
export async function setGuestName(id: unknown, name: unknown): Promise<GuestNameResult> {
  const res = await runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    try {
      await users.setGuestName(supabase, id, name);
    } finally {
      refresh();
    }
  });
  return res?.error ? { error: res.error } : {};
}

export type RemoveFromFacilityResult = { error?: Message };

/**
 * Removes a pending User from the caller's Facility by clearing `facility_id` while preserving
 * their sign-in record and `pending` role so they can enter another Facility code.
 */
export async function removePendingUserFromFacility(id: unknown): Promise<RemoveFromFacilityResult> {
  const res = await runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    try {
      await users.removePendingFromFacility(supabase, id);
    } finally {
      // Also after "already removed" or "not pending": the list must catch up with the other admin.
      refresh();
    }
  });
  return res?.error ? { error: res.error } : {};
}
