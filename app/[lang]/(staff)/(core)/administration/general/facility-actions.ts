"use server";

import { refresh } from "next/cache";
import { guardAction } from "@/lib/action";
import { requireFacilityAdmin } from "@/lib/auth";
import * as facilities from "@/lib/facilities";
import type { Message } from "@/lib/i18n/core";

export type RegenerateFacilityCodeResult = { code?: string; error?: Message };

/** Regenerates the caller's active Facility join code (`facility_admin` only). */
export async function regenerateFacilityCode(): Promise<RegenerateFacilityCodeResult> {
  return guardAction(async () => {
    const { supabase } = await requireFacilityAdmin();
    const code = await facilities.regenerateFacilityCode(supabase);
    refresh();
    return { code };
  });
}
