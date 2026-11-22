"use server";

import { refresh } from "next/cache";
import { isRole, requireAdmin } from "@/lib/auth";
import { UserError, check, idArg } from "@/lib/action";
import type { Message } from "@/lib/i18n/core";
import type { RoleChange } from "./role-change";

export type RolesResult = { done: string[]; error?: Message };

const MAX_CHANGES = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toMessage(e: unknown): Message {
  return e instanceof UserError ? { key: e.key, values: e.values } : e instanceof Error && e.message ? { text: e.message } : { key: "errors.generic" };
}

/** Validates one untrusted change from the client. */
function parseChange(value: unknown): RoleChange {
  if (!value || typeof value !== "object") throw new UserError("errors.invalidRole");
  const { id, role, studentId } = value as Record<string, unknown>;
  if (typeof id !== "string" || !UUID.test(id) || typeof role !== "string" || !isRole(role)) throw new UserError("errors.invalidRole");
  // A Student account is linked to one Student; the database clears the link for other roles.
  if (role !== "student") return { id, role, studentId: null };
  // An unlinked Student account would just sit in the waiting room.
  if (studentId === null || studentId === undefined) throw new UserError("errors.pickStudent");
  return { id, role, studentId: idArg(studentId) };
}

/**
 * Applies role changes in order: approving one person or a batch, a role edit, removing access, and
 * undoing any of those. Stops at the first change that fails and reports which ones went through,
 * so the console can offer undo for exactly those.
 */
export async function setRoles(changes: unknown): Promise<RolesResult> {
  const done: string[] = [];
  try {
    const { supabase, staff } = await requireAdmin();
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > MAX_CHANGES) throw new UserError("errors.invalidSelection");
    const parsed = changes.map(parseChange);
    if (parsed.some((c) => c.id === staff.id && c.role !== "admin")) throw new UserError("errors.ownAdminRole");
    for (const { id, role, studentId } of parsed) {
      const res = await supabase.from("profiles").update({ role, student_id: studentId }).eq("id", id).select("id").single();
      if (res.error?.code === "23505") throw new UserError("errors.studentAlreadyLinked");
      if (res.error?.code === "23514") throw new UserError("errors.studentInactive");
      check(res);
      done.push(id);
    }
    return { done };
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { done, error: toMessage(e) };
  } finally {
    if (done.length > 0) refresh();
  }
}

export type DeleteResult = { error?: Message };

/**
 * Deletes a pending User entirely (their sign-in record and profile); see delete_pending_user().
 * If they sign in again they start over as a new pending User. There is no undo.
 */
export async function deletePendingUser(id: unknown): Promise<DeleteResult> {
  try {
    const { supabase } = await requireAdmin();
    if (typeof id !== "string" || !UUID.test(id)) throw new UserError("errors.invalidSelection");
    const res = await supabase.rpc("delete_pending_user", { p_id: id });
    // Also after "already deleted" or "not pending": the list must catch up with the other admin.
    refresh();
    if (res.error?.code === "P0002") throw new UserError("errors.userAlreadyDeleted");
    if (res.error?.code === "55000") throw new UserError("errors.userNotPending");
    check(res);
    return {};
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { error: toMessage(e) };
  }
}
