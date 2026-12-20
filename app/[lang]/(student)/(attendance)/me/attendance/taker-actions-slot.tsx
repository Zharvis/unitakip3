import "server-only";
import { canTakeRollCalls } from "@/lib/access";
import { requireStudent } from "@/lib/auth";
import * as lists from "@/modules/attendance/lists";
import { RollCallTakerActions } from "./taker-actions";

/** Server gate that mounts Roll call taker floating actions on `/me/attendance` only when granted. */
export async function TakerActions() {
  const { supabase, user } = await requireStudent();
  if (!canTakeRollCalls(user)) return null;
  return <RollCallTakerActions titles={await lists.titles(supabase)} />;
}
