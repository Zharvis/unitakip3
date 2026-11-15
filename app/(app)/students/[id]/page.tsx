import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getLocations, getSettings } from "@/lib/data";
import { dateToLocal, formatDateTime } from "@/lib/time";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, input, label } from "@/components/ui";
import { WeeklyPlan } from "@/components/weekly-plan";
import {
  addException,
  addPlanEntries,
  clearPlan,
  deleteException,
  deletePlanEntry,
  deleteStudent,
  setOutsidePaused,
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
  const { id } = await params;
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";

  const { data: student } = check(
    await supabase
      .from("students")
      .select(
        "*, group_members(group_id), student_schedule_entries(id, weekday, start_time, end_time, title, location:locations(name, color))",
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
        <Link href="/students" className="text-sm text-slate-500 hover:underline">
          ← Students
        </Link>
        <h1 className="text-2xl font-semibold">
          {student.first_name} {student.last_name}
        </h1>
        {student.class_label && <Badge>{student.class_label}</Badge>}
        {!student.is_active && <Badge>inactive</Badge>}
        {settings.holiday_mode && <Badge tone="amber">Holiday mode is on</Badge>}
      </div>

      <Card
        title="Weekly plan (outside school)"
        actions={
          <div className="flex items-center gap-2">
            <ActionForm action={setOutsidePaused}>
              <input type="hidden" name="id" value={student.id} />
              <input type="hidden" name="paused" value={String(!student.outside_paused)} />
              <SubmitButton variant={student.outside_paused ? "primary" : "secondary"}>
                {student.outside_paused ? "Resume plan" : "Pause plan"}
              </SubmitButton>
            </ActionForm>
            {student.student_schedule_entries.length > 0 && (
              <ActionForm action={clearPlan} confirm="Remove all weekly plan entries for this student?">
                <input type="hidden" name="student_id" value={student.id} />
                <SubmitButton variant="danger">Clear plan</SubmitButton>
              </ActionForm>
            )}
          </div>
        }
      >
        {student.outside_paused && (
          <p className="mb-3 text-sm text-amber-700 dark:text-amber-400">
            This plan is paused. The board ignores it until it’s resumed.
          </p>
        )}
        <WeeklyPlan
          entries={student.student_schedule_entries}
          locations={locations}
          owner={{ student_id: student.id }}
          addAction={addPlanEntries}
          deleteAction={deletePlanEntry}
          defaultTitle="School"
        />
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
                  {formatDateTime(e.starts_at, tz)} → {formatDateTime(e.ends_at, tz)}
                </span>
                <span className="font-medium">{e.title}</span>
                <span className="inline-flex items-center gap-1">
                  <Dot color={e.location?.color} />
                  {e.location?.name}
                </span>
                {e.note && <span className="text-slate-500">{e.note}</span>}
                <ActionForm action={deleteException} className="ml-auto">
                  <input type="hidden" name="id" value={e.id} />
                  <SubmitButton variant="danger">Remove</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={addException} resetOnSuccess className="mt-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="student_id" value={student.id} />
          <label className={label}>
            From
            <input type="datetime-local" name="starts_at" required defaultValue={startDefault} className={input} />
          </label>
          <label className={label}>
            To
            <input type="datetime-local" name="ends_at" required defaultValue={endDefault} className={input} />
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
          <SubmitButton>Add</SubmitButton>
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
                <SubmitButton variant="secondary">Save groups</SubmitButton>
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
                  <label className={label}>
                    Class
                    <input name="class_label" defaultValue={student.class_label ?? ""} className={`${input} w-24`} />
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
                  <SubmitButton variant="secondary">Save details</SubmitButton>
                </div>
              </ActionForm>
              <ActionForm
                action={deleteStudent}
                confirm="Delete this student and all of their plans? This can't be undone."
                className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800"
              >
                <input type="hidden" name="id" value={student.id} />
                <SubmitButton variant="danger">Delete student</SubmitButton>
              </ActionForm>
            </>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-slate-500">Class</dt>
              <dd>{student.class_label ?? "—"}</dd>
              <dt className="text-slate-500">Notes</dt>
              <dd>{student.notes ?? "—"}</dd>
            </dl>
          )}
        </Card>
      </div>
    </div>
  );
}
