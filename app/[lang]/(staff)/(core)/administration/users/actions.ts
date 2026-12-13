"use server";

import { refresh } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { errorToMessage, runAction } from "@/lib/action";
import * as users from "@/lib/users";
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
    const { supabase, staff } = await requireAdmin();
    const res = await users.setRoles(supabase, staff.id, changes);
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
    const { supabase } = await requireAdmin();
    try {
      await users.setRollCallTaker(supabase, id, on);
    } finally {
      refresh();
    }
  });
  return res?.error ? { error: res.error } : {};
}

export type DeleteResult = { error?: Message };

/**
 * Deletes a pending User entirely (their sign-in record and profile); see delete_pending_user().
 * If they sign in again they start over as a new pending User. There is no undo.
 */
export async function deletePendingUser(id: unknown): Promise<DeleteResult> {
  const res = await runAction(async () => {
    const { supabase } = await requireAdmin();
    try {
      await users.deletePending(supabase, id);
    } finally {
      // Also after "already deleted" or "not pending": the list must catch up with the other admin.
      refresh();
    }
  });
  return res?.error ? { error: res.error } : {};
}
