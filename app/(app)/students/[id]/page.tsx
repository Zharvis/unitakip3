import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getLocations, getSettings } from "@/lib/data";
import { dateToLocal, formatDateTime } from "@/lib/time";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DateTimeInput } from "@/components/date-time-inputs";
import { Badge, Card, Dot, Empty, backLink, btn, input, label } from "@/components/ui";
import { WeekView } from "@/components/weekly-plan";
import {
  addException,
  deleteException,
  deleteStudent,
  setStudentGroups,
  updateStudent,
} from "../actions";

export const metadata: Metadata = { title: "Student" };

export default function StudentPage({ params }: PageProps<"/students/[id]">) {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <Student params={params} />
    </Suspense>
  );
}

async function Student({ params }: { params: PageProps<"/students/[id]">["params"] }) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";

  const { data: student } = check(
    await supabase
      .from("students")
      .select(
        "*, group_members(group_id), student_schedule_entries(id, weekday, start_time, end_time, title)",
      )
      .eq("id", id)
      .maybeSingle(),
  );
  if (!student) notFound();

  const settings = await getSettings(supabase);
  const tz = settings.timezone;
  const now = new Date();
  const since = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const [locations, groups, exceptions] = await Promise.all([
    getLocations(supabase),
    supabase.from("groups").select("id, name, color").order("name").then(check),
    supabase
      .from("student_exceptions")
      .select("*, location:locations(name, color)")
      .eq("student_id", id)
      .gte("ends_at", since.toISOString())
      .order("starts_at")
      .then(check),
  ]);

  const memberOf = new Set(student.group_members.map((m) => m.group_id));
  const startDefault = dateToLocal(now, tz).slice(0, 11) + "09:00";
  const endDefault = dateToLocal(now, tz).slice(0, 11) + "10:00";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/students" className={backLink}>
          <ArrowLeft className="size-4" aria-hidden />
          Students
        </Link>
        <h1 className="text-2xl font-semibold">
          {student.first_name} {student.last_name}
        </h1>
        {!student.is_active && <Badge>inactive</Badge>}
        {settings.holiday_mode && <Badge tone="amber">Holiday mode is on</Badge>}
      </div>

      <Card
        title="Uni plan"
        actions={
          <div className="flex items-center gap-2">
            {student.outside_paused && <Badge tone="amber">paused</Badge>}
            <Link href={`/students/${student.id}/plan`} className={btn.secondary}>
              <Pencil aria-hidden />
              Edit
            </Link>
          </div>
        }
      >
        <p className="mb-3 text-sm text-slate-500">
          {student.outside_paused
            ? "This plan is paused. The board ignores it until it’s resumed."
            : "The student’s weekly university timetable. During these times the board shows them at Uni."}
        </p>
        {student.student_schedule_entries.length === 0 ? (
          <Empty>No uni plan entries yet.</Empty>
        ) : (
          <WeekView entries={student.student_schedule_entries} fixedLocation={locations.find((l) => l.role === "uni")} />
        )}
      </Card>

      <Card title="One-off entries">
        <p className="mb-3 text-sm text-slate-500">
          These override everything else for their time window, even in holiday mode. Entries that ended
          more than 7 days ago are hidden.
        </p>
        {exceptions.data.length === 0 ? (
          <Empty>None.</Empty>
        ) : (
          <ul className="mb-4 flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {exceptions.data.map((e) => (
              <li key={e.id} className={`flex flex-wrap items-center gap-3 py-2 ${new Date(e.ends_at) < now ? "opacity-50" : ""}`}>
                <span className="font-mono text-xs tabular-nums">
                  {formatDateTime(e.starts_at, tz)}
                  <ArrowRight className="mx-1 inline size-3" aria-label="to" />
                  {formatDateTime(e.ends_at, tz)}
                </span>
                <span className="font-medium">{e.title}</span>
                <span className="inline-flex items-center gap-1">
                  <Dot color={e.location?.color} />
                  {e.location?.name}
                </span>
                {e.note && <span className="text-slate-500">{e.note}</span>}
                <ActionForm action={deleteException} className="ml-auto">
                  <input type="hidden" name="id" value={e.id} />
                  <SubmitButton variant="dangerIcon" title="Remove entry">
                    <Trash2 aria-hidden />
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={addException} resetOnSuccess className="mt-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="student_id" value={student.id} />
          <label className={label}>
            From
            <DateTimeInput name="starts_at" required defaultValue={startDefault} className={input} aria-label="From" />
          </label>
          <label className={label}>
            To
            <DateTimeInput name="ends_at" required defaultValue={endDefault} className={input} aria-label="To" />
          </label>
          <label className={label}>
            Location
            <select name="location_id" required className={input}>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            Title
            <input name="title" required placeholder="e.g. Doctor" className={`${input} w-36`} />
          </label>
          <label className={label}>
            Note
            <input name="note" placeholder="optional" className={input} />
          </label>
          <SubmitButton>
            <Plus aria-hidden />
            Add
          </SubmitButton>
        </ActionForm>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Groups">
          {groups.data.length === 0 ? (
            <Empty>No groups exist yet.</Empty>
          ) : (
            <ActionForm action={setStudentGroups} className="flex flex-col gap-3">
              <input type="hidden" name="student_id" value={student.id} />
              <div className="flex flex-wrap gap-3 text-sm">
                {groups.data.map((g) => (
                  <label key={g.id} className="inline-flex items-center gap-1.5">
                    <input type="checkbox" name="group_id" value={g.id} defaultChecked={memberOf.has(g.id)} />
                    <Dot color={g.color} />
                    {g.name}
                  </label>
                ))}
              </div>
              <div>
                <SubmitButton variant="secondary">
                  <Save aria-hidden />
                  Save groups
                </SubmitButton>
              </div>
            </ActionForm>
          )}
        </Card>

        <Card title="Details">
          {isAdmin ? (
            <>
              <ActionForm action={updateStudent} className="flex flex-col gap-3">
                <input type="hidden" name="id" value={student.id} />
                <div className="flex flex-wrap gap-3">
                  <label className={label}>
                    First name
                    <input name="first_name" required defaultValue={student.first_name} className={input} />
                  </label>
                  <label className={label}>
                    Last name
                    <input name="last_name" required defaultValue={student.last_name} className={input} />
                  </label>
                </div>
                <label className={label}>
                  Notes
                  <textarea name="notes" rows={2} defaultValue={student.notes ?? ""} className={input} />
                </label>
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" name="is_active" defaultChecked={student.is_active} />
                  Active (shown on the board)
                </label>
                <div>
                  <SubmitButton variant="secondary">
                    <Save aria-hidden />
                    Save details
                  </SubmitButton>
                </div>
              </ActionForm>
              <ActionForm
                action={deleteStudent}
                confirm="Delete this student and all of their plans? This can't be undone."
                className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800"
              >
                <input type="hidden" name="id" value={student.id} />
                <SubmitButton variant="danger">
                  <Trash2 aria-hidden />
                  Delete student
                </SubmitButton>
              </ActionForm>
            </>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-slate-500">Notes</dt>
              <dd>{student.notes ?? "—"}</dd>
            </dl>
          )}
        </Card>
      </div>
    </div>
  );
}
