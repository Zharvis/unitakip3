"use server";

import { requireStudent } from "@/lib/auth";
import type { ActionState } from "@/lib/action";
import {
  runCheckSubscription,
  runDeleteSubscription,
  runSaveSubscription,
  runTogglePreference,
  type SaveSubscriptionInput,
  type TogglePreferenceInput,
} from "@/app/[lang]/inbox-action-helpers";

const studentSession = async () => {
  const { supabase, user } = await requireStudent();
  return { supabase, userId: user.id };
};

export async function saveSubscriptionAction(input: SaveSubscriptionInput): Promise<ActionState> {
  return runSaveSubscription(requireStudent, input);
}

export async function deleteSubscriptionAction(endpoint: string): Promise<ActionState> {
  return runDeleteSubscription(requireStudent, endpoint);
}

export async function checkSubscriptionAction(endpoint: string): Promise<boolean> {
  return runCheckSubscription(requireStudent, endpoint);
}

export async function togglePreferenceAction(input: TogglePreferenceInput): Promise<ActionState> {
  return runTogglePreference(studentSession, "student", input);
}
