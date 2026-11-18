import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Check, Eraser, Pause, Play } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { planEntryFromRow } from "@/lib/plan-entry";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, backLink, btn } from "@/components/ui";
import { PlanEditor } from "@/components/plan-editor";
import { addPlanEntries, clearPlan, deletePlanEntry, setOutsidePaused, updatePlanEntry } from "../../actions";

export const generateMetadata = pageTitle("students.plan.title");

type Props = PageProps<"/[lang]/students/[id]/plan">;

export default async function EditUniPlanPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<Empty>{t("common.loading")}</Empty>}>
      <EditUniPlan params={params} />
    </Suspense>
  );
}

async function EditUniPlan({ params }: Pick<Props, "params">) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);

  const { data: student } = check(
    await supabase
      .from("students")
      .select("id, first_name, last_name, outside_paused, student_schedule_entries(id, weekday, start_time, end_time, title)")
      .eq("id", id)
      .maybeSingle(),
  );
  if (!student) notFound();

  const [settings, { data: uni }] = await Promise.all([
    getSettings(supabase),
    supabase.from("locations").select("name, color").eq("role", "uni").maybeSingle(),
  ]);
  const entries = student.student_schedule_entries.map(planEntryFromRow);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/students/${student.id}`} className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("common.fullName", { first: student.first_name, last: student.last_name })}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("students.plan.title")}</h1>
        {settings.holiday_mode && <Badge tone="amber">{t("common.holidayModeOn")}</Badge>}
        <Link href={`/students/${student.id}`} className={`${btn.primary} ms-auto`}>
          <Check aria-hidden />
          {t("common.done")}
        </Link>
      </div>

      <Card
        title={t("students.plan.card")}
        actions={
          <div className="flex items-center gap-2">
            <ActionForm action={setOutsidePaused}>
              <input type="hidden" name="id" value={student.id} />
              <input type="hidden" name="paused" value={String(!student.outside_paused)} />
              <SubmitButton variant={student.outside_paused ? "primary" : "secondary"}>
                {student.outside_paused ? <Play aria-hidden /> : <Pause aria-hidden />}
                {student.outside_paused ? t("students.plan.resume") : t("students.plan.pause")}
              </SubmitButton>
            </ActionForm>
            {entries.length > 0 && (
              <ActionForm action={clearPlan} confirm={t("students.plan.clearConfirm")}>
                <input type="hidden" name="student_id" value={student.id} />
                <SubmitButton variant="danger">
                  <Eraser aria-hidden />
                  {t("students.plan.clear")}
                </SubmitButton>
              </ActionForm>
            )}
          </div>
        }
      >
        <p className="mb-3 text-sm text-mute">
          {student.outside_paused ? t("students.pausedNote") : t("students.plan.note")}
        </p>
        <PlanEditor
          entries={entries}
          fixedLocation={uni}
          actions={{
            add: addPlanEntries.bind(null, student.id),
            update: updatePlanEntry,
            remove: deletePlanEntry,
          }}
          titlePlaceholder={t("students.plan.titlePlaceholder")}
        />
      </Card>
    </div>
  );
}
