import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Check, Eraser, Minus, Pause, Play, Plus, Save } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { parsePublicId } from "@/lib/action";
import { studentHref } from "@/lib/routes";
import * as students from "@/lib/students";
import { holidayModeText } from "@/modules/schedules/holiday-period";
import * as uniPlan from "@/modules/schedules/uni-plan";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, backLink, btn } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@/components/ui/number-input";
import { PlanEditor } from "@/modules/schedules/components/plan-editor";
import { addPlanEntries, clearPlan, deletePlanEntry, setOutsidePaused, setTravelTime, updatePlanEntry } from "../../plan-actions";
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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={studentHref(student.publicId)} className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("common.fullName", { first: student.firstName, last: student.lastName })}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("students.plan.title")}</h1>
        {plan.holiday && <Badge tone="amber">{holidayModeText(i18n, plan.holiday, "badge")}</Badge>}
        <Link href={studentHref(student.publicId)} className={`${btn.primary} ms-auto`}>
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
              <input type="hidden" name="paused" value={String(!plan.outsidePaused)} />
              <SubmitButton variant={plan.outsidePaused ? "primary" : "secondary"}>
                {plan.outsidePaused ? <Play aria-hidden /> : <Pause aria-hidden />}
                {plan.outsidePaused ? t("students.plan.resume") : t("students.plan.pause")}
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
          {plan.outsidePaused ? t("students.pausedNote") : t("students.plan.note")}
        </p>
        <ActionForm action={setTravelTime} className="mb-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="id" value={student.id} />
          <Field>
            <FieldLabel>{t("students.travelTime.label")}</FieldLabel>
            <span className="flex items-center gap-2 text-xs font-normal text-mute">
              <NumberInput
                name="travel_minutes"
                min={uniPlan.TRAVEL_MINUTES.min}
                max={uniPlan.TRAVEL_MINUTES.max}
                step={1}
                defaultValue={plan.travelMinutes ?? null}
              >
                <NumberInputGroup className="w-40">
                  <NumberInputDecrement aria-label={t("input.decrease")}>
                    <Minus aria-hidden />
                  </NumberInputDecrement>
                  <NumberInputControl
                    placeholder={t("students.travelTime.notSet")}
                    aria-describedby="travel-time-hint"
                    className="text-center"
                  />
                  <NumberInputIncrement aria-label={t("input.increase")}>
                    <Plus aria-hidden />
                  </NumberInputIncrement>
                </NumberInputGroup>
              </NumberInput>
              <span>{t("students.travelTime.unit")}</span>
            </span>
          </Field>
          <SubmitButton variant="secondary">
            <Save aria-hidden />
            {t("common.save")}
          </SubmitButton>
          <p id="travel-time-hint" className="basis-full text-xs text-mute">
            {t("students.travelTime.hint", { ...uniPlan.TRAVEL_MINUTES })}
          </p>
        </ActionForm>
        <PlanEditor
          entries={entries}
          fixedLocation={plan.location}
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
