import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Check, Eraser, Pause, Play } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, backLink, btn } from "@/components/ui";
import { PlanEditor } from "@/components/plan-editor";
import { addPlanEntries, clearPlan, deletePlanEntry, setOutsidePaused, updatePlanEntry } from "../../actions";

export const metadata: Metadata = { title: "Edit uni plan" };

type Props = PageProps<"/students/[id]/plan">;

export default function EditUniPlanPage({ params }: Props) {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <EditUniPlan params={params} />
    </Suspense>
  );
}

async function EditUniPlan({ params }: Pick<Props, "params">) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const { supabase } = await requireStaff();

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
  const entries = student.student_schedule_entries;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/students/${student.id}`} className={backLink}>
          <ArrowLeft className="size-4" aria-hidden />
          {student.first_name} {student.last_name}
        </Link>
        <h1 className="text-2xl font-semibold">Edit uni plan</h1>
        {settings.holiday_mode && <Badge tone="amber">Holiday mode is on</Badge>}
        <Link href={`/students/${student.id}`} className={`${btn.primary} ml-auto`}>
          <Check aria-hidden />
          Done
        </Link>
      </div>

      <Card
        title="Weekly uni timetable"
        actions={
          <div className="flex items-center gap-2">
            <ActionForm action={setOutsidePaused}>
              <input type="hidden" name="id" value={student.id} />
              <input type="hidden" name="paused" value={String(!student.outside_paused)} />
              <SubmitButton variant={student.outside_paused ? "primary" : "secondary"}>
                {student.outside_paused ? <Play aria-hidden /> : <Pause aria-hidden />}
                {student.outside_paused ? "Resume plan" : "Pause plan"}
              </SubmitButton>
            </ActionForm>
            {entries.length > 0 && (
              <ActionForm action={clearPlan} confirm="Remove all uni plan entries for this student?">
                <input type="hidden" name="student_id" value={student.id} />
                <SubmitButton variant="danger">
                  <Eraser aria-hidden />
                  Clear plan
                </SubmitButton>
              </ActionForm>
            )}
          </div>
        }
      >
        <p className="mb-3 text-sm text-slate-500">
          {student.outside_paused
            ? "This plan is paused. The board ignores it until it’s resumed."
            : "During these times the board shows the student at Uni. The title is optional, e.g. a course name."}
        </p>
        <PlanEditor
          entries={entries}
          fixedLocation={uni}
          owner={{ student_id: student.id }}
          addAction={addPlanEntries}
          updateAction={updatePlanEntry}
          deleteAction={deletePlanEntry}
          titlePlaceholder="e.g. Math lecture"
        />
      </Card>
    </div>
  );
}
