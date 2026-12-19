import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Check, Eraser, Pause, Play } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { parsePublicId } from "@/lib/action";
import { studentHref } from "@/lib/routes";
import * as students from "@/lib/students";
import { holidayModeText } from "@/modules/schedules/holiday-period";
import * as uniPlan from "@/modules/schedules/uni-plan";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { SubmitButton } from "@/components/action-form";
import { Badge, Card, backLink, btn } from "@/components/ui";
import { PlanEditor } from "@/modules/schedules/components/plan-editor";
import { SaveStatus, SaveStatusProvider, SavingActionForm } from "@/modules/schedules/components/save-status";
import { TravelTimeField } from "@/modules/schedules/components/travel-time-field";
import {
  addPlanEntries,
  clearPlan,
  deletePlanEntries,
  setOutsidePaused,
  setTravelTime,
  updatePlanEntries,
  updatePlanEntry,
} from "../../plan-actions";
import { DetailSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("students.plan.title");

type Props = PageProps<"/[lang]/students/[id]/plan">;

export default async function EditUniPlanPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <EditUniPlan params={params} />
    </Suspense>
  );
}

async function EditUniPlan({ params }: Pick<Props, "params">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const [{ supabase }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t } = i18n;

  const student = await students.byPublicId(supabase, publicId);
  if (!student) notFound();
  const plan = await uniPlan.of(supabase, student.id);
  if (!plan) notFound();
  const { entries } = plan;

  // Every change on the page saves as it is made; the header says whether it has been.
  return (
    <SaveStatusProvider>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={studentHref(student.publicId)} className={backLink}>
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
            {t("common.fullName", { first: student.firstName, last: student.lastName })}
          </Link>
          <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("students.plan.title")}</h1>
          {plan.holiday && <Badge tone="amber">{holidayModeText(i18n, plan.holiday, "badge")}</Badge>}
          <div className="ms-auto flex items-center gap-3">
            <SaveStatus />
            <Link href={studentHref(student.publicId)} className={btn.secondary}>
              <Check aria-hidden />
              {t("common.done")}
            </Link>
          </div>
        </div>

        <Card
          title={t("students.plan.card")}
          actions={
            <div className="flex items-center gap-2">
              <SavingActionForm action={setOutsidePaused}>
                <input type="hidden" name="id" value={student.id} />
                <input type="hidden" name="paused" value={String(!plan.outsidePaused)} />
                <SubmitButton variant="secondary">
                  {plan.outsidePaused ? <Play aria-hidden /> : <Pause aria-hidden />}
                  {plan.outsidePaused ? t("students.plan.resume") : t("students.plan.pause")}
                </SubmitButton>
              </SavingActionForm>
              {entries.length > 0 && (
                <SavingActionForm action={clearPlan} confirm={t("students.plan.clearConfirm")}>
                  <input type="hidden" name="student_id" value={student.id} />
                  <SubmitButton variant="danger">
                    <Eraser aria-hidden />
                    {t("students.plan.clear")}
                  </SubmitButton>
                </SavingActionForm>
              )}
            </div>
          }
        >
          <p className="mb-3 text-sm text-mute">
            {plan.outsidePaused ? t("students.pausedNote") : t("students.plan.note")}
          </p>
          <TravelTimeField
            studentId={student.id}
            minutes={plan.travelMinutes}
            range={uniPlan.TRAVEL_MINUTES}
            action={setTravelTime}
          />
          <PlanEditor
            entries={entries}
            fixedLocation={plan.location}
            actions={{
              add: addPlanEntries.bind(null, student.id),
              update: updatePlanEntry,
              updateEach: updatePlanEntries,
              remove: deletePlanEntries,
            }}
            titlePlaceholder={t("students.plan.titlePlaceholder")}
          />
        </Card>
      </div>
    </SaveStatusProvider>
  );
}
