import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, History, Inbox, Pencil, Save, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import * as board from "@/modules/schedules/board";
import { kindSections } from "@/lib/group-kind";
import { getGroups } from "@/lib/data";
import { getLocations } from "@/modules/schedules/data";
import { holidayModeText } from "@/modules/schedules/holiday-period";
import { groupOf } from "@/lib/membership";
import * as exceptions from "@/modules/schedules/exceptions";
import { todayExceptionTimes } from "@/modules/schedules/exception-times";
import * as uniPlan from "@/modules/schedules/uni-plan";
import * as submissions from "@/modules/schedules/uni-plan-submission";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { NowNextStrip } from "@/modules/schedules/components/now-next-strip";
import { SubmissionDecision } from "@/modules/schedules/components/submission-decision";
import { SubmissionDiff } from "@/modules/schedules/components/submission-diff";
import { SubmissionHistory } from "@/modules/schedules/components/submission-history";
import { EditableException, ExceptionForm } from "@/modules/schedules/components/exception-form";
import { ExceptionRow, ExceptionSummary } from "@/modules/schedules/components/exception-row";
import { Badge, Card, Dot, Empty, backLink, btn, input, label } from "@/components/ui";
import { WeekView } from "@/modules/schedules/components/weekly-plan";
import { addException } from "../../exceptions/actions";
import {
  deleteStudent,
  setStudentClubs,
  setStudentGroup,
  updateStudent,
} from "../actions";
import { DetailSkeleton } from "@/components/skeleton";
import { TravelTime } from "@/modules/schedules/components/travel-time";

export const generateMetadata = pageTitle("students.pageTitle");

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
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t, f } = i18n;
  const isAdmin = staff.role === "admin";

  const [{ data: student }, plan, { expectedFrom, lastChanged: planChangedAt, outOfDate }] = await Promise.all([
    supabase
      .from("students")
      .select("id, first_name, last_name, is_active, group_members(group_id, group_kind)")
      .eq("id", id)
      .maybeSingle()
      .then(check),
    uniPlan.of(supabase, id),
    uniPlan.outOfDate(supabase, id),
  ]);
  if (!student || !plan) notFound();

  const now = new Date();

  const [
    locations,
    groups,
    recent,
    nowBlock,
    nextBlock,
    { data: notes },
    submission,
    { data: account },
    decided,
  ] = await Promise.all([
    getLocations(supabase),
    getGroups(supabase),
    exceptions.recentOf(supabase, id, now),
    board.now(supabase, t, now, id),
    board.next(supabase, t, now, id),
    // Staff notes aren't readable from the table (students must not see them).
    supabase.rpc("student_notes", { p_student: id }).then(check),
    // A pending Uni plan submission, ready to review right here.
    submissions.pendingFor(supabase, id).then((p) => (p ? submissions.forReview(supabase, p.id) : null)),
    supabase.from("profiles").select("email").eq("student_id", id).maybeSingle().then(check),
    submissions.historyFor(supabase, id, { limit: HISTORY_LIMIT }),
  ]);

  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const memberOf = new Set(student.group_members.map((m) => m.group_id));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/students" className={backLink}>
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("nav.students")}
        </Link>
        <h1 className="text-2xl font-bold tracking-[-0.01em]">{name}</h1>
        {!student.is_active && <Badge>{t("common.inactive")}</Badge>}
        {plan.holiday && <Badge tone="amber">{holidayModeText(i18n, plan.holiday, "badge")}</Badge>}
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
            <span className="text-sm">{t("submissions.submittedAt", { time: f.dateTime(submission.submitted_at) })}</span>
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
          next={nextBlock}
          from={now.toISOString()}
        />
      )}

      <Card
        title={t("students.uniPlan")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {outOfDate && <Badge tone="amber">{t("students.outOfDate")}</Badge>}
            {plan.outsidePaused && <Badge tone="amber">{t("common.paused")}</Badge>}
            <Link href={`/students/${student.id}/plan`} className={btn.secondary}>
              <Pencil aria-hidden />
              {t("common.edit")}
            </Link>
          </div>
        }
      >
        <p className="mb-3 text-sm text-mute">
          {plan.outsidePaused ? t("students.pausedNote") : t("students.uniPlanNote")}
        </p>
        <TravelTime minutes={plan.travelMinutes} t={t} />
        <p className="mb-3 text-sm">
          <span className="font-semibold">{t("students.uniPlanChanged.label")}:</span>{" "}
          {planChangedAt === null ? (
            <span className="text-mute">{t("students.uniPlanChanged.never")}</span>
          ) : (
            <time dateTime={planChangedAt}>{f.dateTime(planChangedAt)}</time>
          )}
        </p>
        {outOfDate && expectedFrom && (
          <p className="mb-3 text-sm font-semibold text-warn">
            {t("students.outOfDateNote", { date: f.isoDate(expectedFrom) })}
          </p>
        )}
        {plan.entries.length === 0 ? (
          <Empty>{t("students.noUniEntries")}</Empty>
        ) : (
          <WeekView entries={plan.entries} fixedLocation={plan.location} />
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
        <SubmissionHistory items={decided} linked />
      </Card>

      <Card title={t("students.exceptions.title")}>
        <p className="mb-3 text-sm text-mute">{t("students.exceptions.hint", { days: exceptions.HIDE_AFTER_DAYS })}</p>
        {recent.length === 0 ? (
          <Empty>{t("common.noneFound")}</Empty>
        ) : (
          <ul className="mb-4 flex flex-col divide-y divide-line text-sm">
            {recent.map((e) => (
              <ExceptionRow key={e.id} ended={new Date(e.endsAt) < now}>
                <EditableException exception={e} locations={locations}>
                  <ExceptionSummary exception={e} t={t} f={f} />
                </EditableException>
              </ExceptionRow>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <ExceptionForm
            action={addException}
            locations={locations}
            initial={todayExceptionTimes(now)}
            hidden={{ student_id: student.id }}
            resetOnSuccess
            secondary={!!submission}
          />
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        {kindSections(groups).map(({ kind, items }) =>
          kind === "group" ? (
            <GroupCard key={kind} studentId={student.id} options={items} groupId={groupOf(student.group_members)} />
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
  groupId,
}: {
  studentId: number;
  options: MembershipOption[];
  groupId: number | null;
}) {
  const { t } = await getI18n();
  const current = options.find((g) => g.id === groupId);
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
