import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { planEntryFromRow } from "@/lib/plan-entry";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { Card, Notice, backLink } from "@/components/ui";
import { UniPlanDraft } from "@/components/uni-plan-draft";
import { MyWeekShell } from "../shell";
import { submitUniPlan } from "../actions";

export const generateMetadata = pageTitle("myWeek.edit.title");

/**
 * "Change my uni plan": a Student account proposes a new Uni plan, starting from the current one.
 * Sending it creates a Uni plan submission (see docs/CONTEXT.md); the Uni plan itself is unchanged.
 */
export default function ChangeUniPlanPage() {
  return (
    <Suspense fallback={<MyWeekShell wide />}>
      <ChangeUniPlan />
    </Suspense>
  );
}

async function ChangeUniPlan() {
  const [{ supabase, studentId }, { t, f }] = await Promise.all([requireStudent(), getI18n()]);

  const [{ data: student }, { data: settings }, { data: entries }, { data: uniLocation }, { data: pending }] = await Promise.all([
    supabase.from("students").select("first_name, last_name").eq("id", studentId).single().then(check),
    supabase.from("app_settings").select("timezone").single().then(check),
    supabase
      .from("student_schedule_entries")
      .select("weekday, start_time, end_time, title")
      .eq("student_id", studentId)
      .order("weekday")
      .order("start_time")
      .then(check),
    supabase.from("locations").select("name, color").eq("role", "uni").maybeSingle().then(check),
    supabase
      .from("uni_plan_submissions")
      .select("submitted_at")
      .eq("student_id", studentId)
      .eq("status", "pending")
      .maybeSingle()
      .then(check),
  ]);

  return (
    <MyWeekShell name={t("common.fullName", { first: student.first_name, last: student.last_name })} wide>
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/my-week" className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("myWeek.title")}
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
    </MyWeekShell>
  );
}
