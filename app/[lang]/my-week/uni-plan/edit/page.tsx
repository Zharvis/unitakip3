import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { getUniLocation } from "@/lib/data";
import { planEntryFromRow } from "@/lib/plan-entry";
import { pendingFor } from "@/lib/uni-plan-submission";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { Card, Notice, backLink } from "@/components/ui";
import { UniPlanDraft } from "@/components/uni-plan-draft";
import { submitUniPlan } from "../../actions";
import { DetailSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("myWeek.edit.title");

/**
 * "Change my uni plan": a Student account proposes a new Uni plan, starting from the current one.
 * Sending it creates a Uni plan submission (see docs/CONTEXT.md); the Uni plan itself is unchanged.
 */
export default async function ChangeUniPlanPage() {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} header={false} />}>
      <ChangeUniPlan />
    </Suspense>
  );
}

async function ChangeUniPlan() {
  const [{ supabase, studentId }, { t, f }] = await Promise.all([requireStudent(), getI18n()]);

  const [{ data: settings }, { data: entries }, uniLocation, pending] = await Promise.all([
    supabase.from("app_settings").select("timezone").single().then(check),
    supabase
      .from("student_schedule_entries")
      .select("weekday, start_time, end_time, title")
      .eq("student_id", studentId)
      .order("weekday")
      .order("start_time")
      .then(check),
    getUniLocation(supabase),
    pendingFor(supabase, studentId),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/my-week/uni-plan" className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("myWeek.uniPlan.title")}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("myWeek.edit.title")}</h1>
      </div>

      {pending && (
        <Notice tone="amber">
          {t("myWeek.edit.replacesPending", { time: f.dateTime(pending.submitted_at, settings.timezone) })}
        </Notice>
      )}

      <Card title={t("students.plan.card")}>
        <p className="mb-3 text-sm text-mute">{t("myWeek.edit.note")}</p>
        <UniPlanDraft initial={entries.map(planEntryFromRow)} fixedLocation={uniLocation} submitAction={submitUniPlan} />
      </Card>
    </div>
  );
}
