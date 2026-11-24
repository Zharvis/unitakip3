"use server";

import { requireStaff } from "@/lib/auth";
import type { ActionState } from "@/lib/action";
import {
  runCheckSubscription,
  runDeleteSubscription,
  runSaveSubscription,
  runTogglePreference,
  type SaveSubscriptionInput,
  type TogglePreferenceInput,
} from "@/app/[lang]/inbox-action-helpers";

const staffSession = async () => {
  const { supabase, staff } = await requireStaff();
  return { supabase, userId: staff.id };
};

export async function saveSubscriptionAction(input: SaveSubscriptionInput): Promise<ActionState> {
  return runSaveSubscription(requireStaff, input);
}

export async function deleteSubscriptionAction(endpoint: string): Promise<ActionState> {
  return runDeleteSubscription(requireStaff, endpoint);
}

export async function checkSubscriptionAction(endpoint: string): Promise<boolean> {
  return runCheckSubscription(requireStaff, endpoint);
}

export async function togglePreferenceAction(input: TogglePreferenceInput): Promise<ActionState> {
  return runTogglePreference(staffSession, "staff", input);
}
