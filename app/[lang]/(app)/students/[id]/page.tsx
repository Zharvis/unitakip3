import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, History, Inbox, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { blockDescriber } from "@/lib/block";
import { kindSections } from "@/lib/group-kind";
import { getLocations, getNextBlocks, getSettings } from "@/lib/data";
import { planEntryFromRow } from "@/lib/plan-entry";
import { dateToLocal } from "@/lib/time";
import * as submissions from "@/lib/uni-plan-submission";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { NowNextStrip } from "@/components/now-next-strip";
import { SubmissionDecision } from "@/components/submission-decision";
import { SubmissionDiff } from "@/components/submission-diff";
import { SubmissionHistory } from "@/components/submission-history";
import { DateTimeInput } from "@/components/date-time-inputs";
import { Badge, Card, Dot, Empty, backLink, btn, input, label } from "@/components/ui";
import { WeekView } from "@/components/weekly-plan";
import {
  addException,
  deleteException,
  deleteStudent,
  setStudentClubs,
  setStudentGroup,
  updateStudent,
} from "../actions";
import { DetailSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("students.pageTitle");

/** One-off entries that ended longer ago than this are hidden. */
const HIDE_AFTER_DAYS = 7;

/** How many decided Uni plan submissions the student page lists. */
const HISTORY_LIMIT = 10;

export default async function StudentPage({ params }: PageProps<"/[lang]/students/[id]">) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <Student params={params} />
    </Suspense>
  );
}

async function Student({ params }: { params: PageProps<"/[lang]/students/[id]">["params"] }) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const isAdmin = staff.role === "admin";

  const [{ data: student }, settings] = await Promise.all([
    supabase
      .from("students")
      .select(
        "id, first_name, last_name, is_active, outside_paused, group_members(group_id), student_schedule_entries(id, weekday, start_time, end_time, title)",
      )
      .eq("id", id)
      .maybeSingle()
      .then(check),
    getSettings(supabase),
  ]);
  if (!student) notFound();

  const tz = settings.timezone;
  const now = new Date();
  const since = new Date(now.getTime() - HIDE_AFTER_DAYS * 24 * 3600 * 1000);

  const locationsPromise = getLocations(supabase);
  const groupsPromise = supabase.from("groups").select("id, name, color, kind").order("name").then(check).then((r) => r.data);
  const describePromise = Promise.all([locationsPromise, groupsPromise]).then(([locations, groups]) =>
    blockDescriber({ locations, groups }),
  );
  const [
    locations,
    describeBlock,
    groups,
    exceptions,
    current,
    nextById,
    { data: notes },
    submission,
    { data: account },
    decided,
  ] = await Promise.all([
    locationsPromise,
    describePromise,
    groupsPromise,
    supabase
      .from("student_exceptions")
      .select("*, location:locations(name, color), creator:profiles!student_exceptions_created_by_fkey(full_name, email)")
      .eq("student_id", id)
      .gte("ends_at", since.toISOString())
      .order("starts_at")
      .then(check),
    supabase.rpc("board_at", { p_at: now.toISOString() }).eq("student_id", id).maybeSingle().then(check),
    getNextBlocks(supabase, now, describePromise, id),
    // Staff notes aren't readable from the table (students must not see them).
    supabase.rpc("student_notes", { p_student: id }).then(check),
    // A pending Uni plan submission, ready to review right here.
    submissions.pendingFor(supabase, id).then((p) => (p ? submissions.forReview(supabase, p.id) : null)),
    supabase.from("profiles").select("email").eq("student_id", id).maybeSingle().then(check),
    submissions.historyFor(supabase, id, { limit: HISTORY_LIMIT }),
  ]);
  const nowBlock = current.data ? describeBlock(current.data) : null;

  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const memberOf = new Set(student.group_members.map((m) => m.group_id));
  const startDefault = dateToLocal(now, tz).slice(0, 11) + "09:00";
  const endDefault = dateToLocal(now, tz).slice(0, 11) + "10:00";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/students" className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("nav.students")}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{name}</h1>
        {!student.is_active && <Badge>{t("common.inactive")}</Badge>}
        {settings.holiday_mode && <Badge tone="amber">{t("common.holidayModeOn")}</Badge>}
        <Link href={`/history?student=${student.id}`} className={`${btn.secondary} ms-auto`}>
          <History aria-hidden />
          {t("nav.history")}
        </Link>
      </div>

      {submission && (
        <section
          aria-labelledby="pending-submission"
          className="flex flex-col gap-3 rounded-[var(--radius-room)] bg-warn-soft p-4 text-warn"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Inbox className="size-5 shrink-0" aria-hidden />
            <h2 id="pending-submission" className="text-base font-bold">
              {t("students.pending.title")}
            </h2>
            <span className="text-sm">{t("submissions.submittedAt", { time: f.dateTime(submission.submitted_at, tz) })}</span>
            <Link
              href={`/submissions/${submission.id}`}
              className="ms-auto inline-flex items-center gap-1 text-sm font-semibold hover:underline"
            >
              {t("students.pending.fullView")}
              <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
            </Link>
          </div>
          <div className="rounded-[var(--radius-card)] bg-surface px-3 py-0.5 text-ink shadow-[var(--shadow-card)]">
            {submission.submitted.length === 0 ? (
              <p className="py-2 text-sm text-mute">{t("submissions.emptyPlan")}</p>
            ) : (
              <SubmissionDiff diff={submission.diff} />
            )}
          </div>
          <p className="text-sm">{t("students.pending.note")}</p>
          <SubmissionDecision id={submission.id} name={name} />
        </section>
      )}

      {student.is_active && (
        <NowNextStrip
          now={nowBlock}
          until={current.data?.ends_at}
          next={nextById.get(student.id)}
          from={now.toISOString()}
          timezone={tz}
        />
      )}

      <Card
        title={t("students.uniPlan")}
        actions={
          <div className="flex items-center gap-2">
            {student.outside_paused && <Badge tone="amber">{t("common.paused")}</Badge>}
            <Link href={`/students/${student.id}/plan`} className={btn.secondary}>
              <Pencil aria-hidden />
              {t("common.edit")}
            </Link>
          </div>
        }
      >
        <p className="mb-3 text-sm text-mute">
          {student.outside_paused ? t("students.pausedNote") : t("students.uniPlanNote")}
        </p>
        {student.student_schedule_entries.length === 0 ? (
          <Empty>{t("students.noUniEntries")}</Empty>
        ) : (
          <WeekView entries={student.student_schedule_entries.map(planEntryFromRow)} fixedLocation={locations.find((l) => l.role === "uni")} />
        )}
      </Card>

      <Card title={t("students.account.title")}>
        <p className="mb-3 text-sm">
          {account ? (
            <>
              <span className="font-semibold">{t("students.account.linked")}</span>{" "}
              <span className="text-mute">{account.email}</span>
            </>
          ) : (
            <span className="text-mute">{t("students.account.none")}</span>
          )}
        </p>
        <h3 className="mb-1 text-xs font-bold text-mute">{t("students.account.history")}</h3>
        <SubmissionHistory items={decided} timezone={tz} linked />
      </Card>

      <Card title={t("students.exceptions.title")}>
        <p className="mb-3 text-sm text-mute">{t("students.exceptions.hint", { days: HIDE_AFTER_DAYS })}</p>
        {exceptions.data.length === 0 ? (
          <Empty>{t("common.noneFound")}</Empty>
        ) : (
          <ul className="mb-4 flex flex-col divide-y divide-line text-sm">
            {exceptions.data.map((e) => (
              <li key={e.id} className={`flex flex-wrap items-center gap-3 py-2 ${new Date(e.ends_at) < now ? "opacity-50" : ""}`}>
                <span className="text-xs tabular-nums">
                  {f.dateTime(e.starts_at, tz)}
                  <ArrowRight className="mx-1 inline size-3 rtl:rotate-180" aria-label={t("students.exceptions.range")} />
                  {f.dateTime(e.ends_at, tz)}
                </span>
                <span className="font-medium">{e.title}</span>
                <span className="inline-flex items-center gap-1">
                  <Dot color={e.location?.color} />
                  {e.location?.name}
                </span>
                {e.note && <span className="text-mute">{e.note}</span>}
                {e.creator && (
                  <span className="text-xs text-faint" title={f.dateTime(e.created_at, tz)}>
                    {t("students.exceptions.addedBy", { name: e.creator.full_name || e.creator.email })}
                  </span>
                )}
                <ActionForm action={deleteException} className="ms-auto">
                  <input type="hidden" name="id" value={e.id} />
                  <SubmitButton variant="dangerIcon" title={t("students.exceptions.remove")}>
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
            {t("common.from")}
            <DateTimeInput name="starts_at" required defaultValue={startDefault} className={input} aria-label={t("common.from")} />
          </label>
          <label className={label}>
            {t("common.to")}
            <DateTimeInput name="ends_at" required defaultValue={endDefault} className={input} aria-label={t("common.to")} />
          </label>
          <label className={label}>
            {t("common.location")}
            <select name="location_id" required className={input}>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            {t("common.title")}
            <input name="title" required placeholder={t("students.exceptions.titlePlaceholder")} className={`${input} w-36`} />
          </label>
          <label className={label}>
            {t("students.exceptions.note")}
            <input name="note" placeholder={t("common.optional")} className={input} />
          </label>
          <SubmitButton variant={submission ? "secondary" : "primary"}>
            <Plus aria-hidden />
            {t("common.add")}
          </SubmitButton>
        </ActionForm>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        {kindSections(groups).map(({ kind, items }) =>
          kind === "group" ? (
            <GroupCard key={kind} studentId={student.id} options={items} memberOf={memberOf} />
          ) : (
            <ClubsCard key={kind} studentId={student.id} options={items} memberOf={memberOf} />
          ),
        )}

        <Card title={t("students.details.title")}>
          {isAdmin ? (
            <>
              <ActionForm action={updateStudent} className="flex flex-col gap-3">
                <input type="hidden" name="id" value={student.id} />
                <div className="flex flex-wrap gap-3">
                  <label className={label}>
                    {t("students.firstName")}
                    <input name="first_name" required defaultValue={student.first_name} className={input} />
                  </label>
                  <label className={label}>
                    {t("students.lastName")}
                    <input name="last_name" required defaultValue={student.last_name} className={input} />
                  </label>
                </div>
                <label className={label}>
                  {t("students.details.notes")}
                  <textarea name="notes" rows={2} defaultValue={notes ?? ""} className={input} />
                </label>
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" name="is_active" defaultChecked={student.is_active} />
                  {t("students.details.active")}
                </label>
                <div>
                  <SubmitButton variant="secondary">
                    <Save aria-hidden />
                    {t("students.details.save")}
                  </SubmitButton>
                </div>
              </ActionForm>
              <ActionForm
                action={deleteStudent}
                confirm={t("students.details.deleteConfirm")}
                className="mt-4 border-t border-line pt-4"
              >
                <input type="hidden" name="id" value={student.id} />
                <SubmitButton variant="danger">
                  <Trash2 aria-hidden />
                  {t("students.details.delete")}
                </SubmitButton>
              </ActionForm>
            </>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-mute">{t("students.details.notes")}</dt>
              <dd>{notes ?? "—"}</dd>
            </dl>
          )}
        </Card>
      </div>
    </div>
  );
}

type MembershipOption = { id: number; name: string; color: string | null };

/** The student's one Group, as a picker: picking another Group moves them, "No group" clears it. */
async function GroupCard({
  studentId,
  options,
  memberOf,
}: {
  studentId: number;
  options: MembershipOption[];
  memberOf: Set<number>;
}) {
  const { t } = await getI18n();
  const current = options.find((g) => memberOf.has(g.id));
  return (
    <Card title={t("students.groups.title")}>
      {options.length === 0 ? (
        <Empty>{t("students.groups.none")}</Empty>
      ) : (
        <ActionForm action={setStudentGroup} className="flex flex-col gap-3">
          <input type="hidden" name="student_id" value={studentId} />
          <p className="text-sm text-mute">{t("students.groups.hint")}</p>
          <label className={label}>
            {t("students.groups.group")}
            <span className="inline-flex items-center gap-2">
              <Dot color={current?.color} />
              <select name="group_id" defaultValue={current?.id ?? ""} className={`${input} flex-1`}>
                <option value="">{t("students.groups.noGroup")}</option>
                {options.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <div>
            <SubmitButton variant="secondary">
              <Save aria-hidden />
              {t("students.groups.save")}
            </SubmitButton>
          </div>
        </ActionForm>
      )}
    </Card>
  );
}

/** The student's Clubs: any number of them, saved together. Their Group is left alone. */
async function ClubsCard({
  studentId,
  options,
  memberOf,
}: {
  studentId: number;
  options: MembershipOption[];
  memberOf: Set<number>;
}) {
  const { t } = await getI18n();
  return (
    <Card title={t("students.clubs.title")}>
      {options.length === 0 ? (
        <Empty>{t("students.clubs.none")}</Empty>
      ) : (
        <ActionForm action={setStudentClubs} className="flex flex-col gap-3">
          <input type="hidden" name="student_id" value={studentId} />
          <div className="flex flex-wrap gap-3 text-sm">
            {options.map((g) => (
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
              {t("students.clubs.save")}
            </SubmitButton>
          </div>
        </ActionForm>
      )}
    </Card>
  );
}
