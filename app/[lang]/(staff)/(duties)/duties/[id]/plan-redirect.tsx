import { notFound, redirect } from "next/navigation";
import { parsePublicId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import * as plans from "@/modules/duties/plans";
import { planHref } from "@/modules/duties/plans-model";

/**
 * Older `/duties/[id]` links: a Scheduled plan now opens under the Draft and an archived plan in the
 * Archive, each where its menu entry is highlighted. 404 for malformed, unknown, draft or active ids.
 */
export async function PlanRedirect({ params, suffix }: { params: Promise<{ id: string }>; suffix: "" | "/edit" }): Promise<never> {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const { supabase } = await requireStaff();
  const planned = await plans.plannedRoundByPublicId(supabase, publicId);
  if (planned) redirect(`${planHref(planned.plan)}${suffix}`);
  const archived = await plans.archivedPlanByPublicId(supabase, publicId);
  if (archived) redirect(`${planHref(archived.plan)}${suffix}`);
  notFound();
}
