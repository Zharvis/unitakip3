"use server";

// Admin-only Server Actions for Core Cycles in Settings → General.
// Every action enforces admin role before delegating to lib/cycles-server.ts (where RLS applies).
import { refresh } from "next/cache";
import { idField, runAction, type ActionState } from "@/lib/action";
import { requireFacilityAdmin } from "@/lib/auth";
import * as cycles from "@/lib/cycles-server";

function admin(run: (supabase: Awaited<ReturnType<typeof requireFacilityAdmin>>["supabase"]) => Promise<unknown>): Promise<ActionState> {
  return runAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    await run(supabase);
    refresh();
  });
}

export async function createCycle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => cycles.add(s, form));
}

export async function updateCycle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => cycles.update(s, idField(form, "id"), form));
}

export async function deleteCycle(_p: ActionState, form: FormData): Promise<ActionState> {
  return admin((s) => cycles.remove(s, idField(form, "id")));
}
