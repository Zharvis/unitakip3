import Link from "next/link";
import { Suspense } from "react";
import { Send, Undo2 } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { latestFor } from "@/lib/uni-plan-submission";
import { blockDescriber, type Block, type BlockRow } from "@/lib/block";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, Notice, btn } from "@/components/ui";
import { localDayKey, localWeekday } from "@/lib/time";
import { withdrawUniPlanSubmission } from "./actions";
import { DetailSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("myWeek.title");

/**
 * My week: the home page of a Student account (see docs/CONTEXT.md), in the student shell
 * (./layout.tsx). RLS scopes every query to the student's own data, so board_at(), board_next()
 * and board_week() return only their rows. The prompt to send a uni plan shows only while the
 * student has none; otherwise the plan lives on its own tab (./uni-plan).
 */
export default async function MyWeekPage() {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} header={false} />}>
      <MyWeek />
    </Suspense>
  );
}

async function MyWeek() {
  const [{ supabase, studentId }, { t, f }] = await Promise.all([requireStudent(), getI18n()]);
  const now = new Date();
  const at = now.toISOString();

  const [
    { data: student },
    { data: settings },
    { data: locations },
    { data: groups },
    current,
    next,
    { data: week },
    latest,
    { count: entryCount },
  ] = await Promise.all([
      supabase.from("students").select("outside_paused").eq("id", studentId).single().then(check),
      supabase.from("app_settings").select("timezone, holiday_mode").single().then(check),
      supabase.from("locations").select("id, name, color").then(check),
      // Only the student's own groups are readable.
      supabase.from("groups").select("id, name, color").then(check),
      supabase.rpc("board_at", { p_at: at }).maybeSingle().then(check),
      supabase.rpc("board_next", { p_at: at }).maybeSingle().then(check),
      // The facility-local week (Monday to Sunday), one block per change, split at midnight.
      supabase.rpc("board_week", { p_at: at }).then(check),
      // The latest submission: pending, or how staff decided it.
      latestFor(supabase, studentId),
      supabase
        .from("student_schedule_entries")
        .select("id", { count: "exact", head: true })
        .eq("student_id", studentId)
        .then(check),
    ]);
  const tz = settings.timezone;
  const describe = blockDescriber({ locations, groups });

  const pending = latest?.status === "pending" ? latest : null;
  // Only confirmed and rejected submissions have a review time.
  const decision = latest?.reviewed_at
    ? {
        status: latest.status,
        values: { sent: f.dateTime(latest.submitted_at, tz), time: f.dateTime(latest.reviewed_at, tz) },
        reason: latest.reason,
      }
    : null;

  // A confirmed submission with no entries means "no uni classes": don't ask again.
  const askForUniPlan = (entryCount ?? 0) === 0 && latest?.status !== "confirmed";
  const paused = settings.holiday_mode ? "myWeek.pausedHoliday" : student.outside_paused ? "myWeek.pausedOutside" : null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("myWeek.title")}</h1>

      {paused && <Notice tone="amber">{t(paused)}</Notice>}

      {askForUniPlan && (
        <Card
          title={
            <span className="flex items-center gap-2">
              {t("myWeek.uniPlan.missingTitle")}
              {pending && <Badge tone="amber">{t("myWeek.uniPlan.pending")}</Badge>}
            </span>
          }
        >
          {pending ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="text-sm">
                {t("myWeek.uniPlan.pendingNote", { time: f.dateTime(pending.submitted_at, tz) })}
              </p>
              <ActionForm action={withdrawUniPlanSubmission} confirm={t("myWeek.uniPlan.withdrawConfirm")}>
                <input type="hidden" name="id" value={pending.id} />
                <SubmitButton variant="danger">
                  <Undo2 aria-hidden />
                  {t("myWeek.uniPlan.withdraw")}
                </SubmitButton>
              </ActionForm>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3">
              {decision?.status === "rejected" && (
                <p className="text-sm font-semibold">
                  {t("myWeek.uniPlan.rejected", decision.values)}
                  {decision.reason && <> {t("myWeek.uniPlan.rejectedReason", { reason: decision.reason })}</>}
                </p>
              )}
              <p className="text-sm text-mute">{t("myWeek.uniPlan.missingNote")}</p>
              <Link href="/my-week/uni-plan/edit" className={btn.primary}>
                <Send aria-hidden />
                {t("myWeek.uniPlan.send")}
              </Link>
            </div>
          )}
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {current.data && (
          <BlockCard
            heading={t("next.now")}
            block={describe(current.data)}
            when={current.data.ends_at && t("myWeek.until", { time: f.time(current.data.ends_at, tz) })}
            oneOffLabel={t("board.oneOff")}
            clubLabel={t("board.club")}
          />
        )}

        {next.data ? (
          <BlockCard
            heading={t("next.title")}
            block={describe(next.data)}
            when={t(f.date(next.data.change_at, tz) !== f.date(at, tz) ? "myWeek.fromTomorrow" : "myWeek.from", {
              time: f.time(next.data.change_at, tz),
            })}
            oneOffLabel={t("board.oneOff")}
            clubLabel={t("board.club")}
          />
        ) : (
          <Card title={t("next.title")}>
            <Empty>{t("next.none")}</Empty>
          </Card>
        )}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-bold">{t("myWeek.week")}</h2>
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {weekDays(week, tz).map((day) => (
            <Card
              key={day.key}
              title={
                <span className="flex items-center gap-2">
                  {t("myWeek.dayHeading", { weekday: f.weekday(day.weekday, "long"), date: f.date(day.blocks[0].starts_at, tz) })}
                  {day.key === localDayKey(now, tz) && <Badge tone="blue">{t("myWeek.today")}</Badge>}
                </span>
              }
            >
              <ol className="-mx-2 flex flex-col">
                {day.blocks.map((b) => {
                  const d = describe(b);
                  const isNow = Date.parse(b.starts_at) <= now.getTime() && now.getTime() < Date.parse(b.ends_at);
                  return (
                    <li
                      key={b.starts_at}
                      aria-current={isNow ? "time" : undefined}
                      className={`flex items-baseline gap-3 border-t border-line px-2 py-2 text-sm first:border-t-0 ${
                        isNow ? "rounded-[0.75rem] bg-pine-soft" : ""
                      }`}
                    >
                      <span className={`${f.is12h ? "w-[9.5rem]" : "w-[6.5rem]"} shrink-0 tabular-nums text-mute`}>
                        {t("myWeek.timeRange", { start: f.time(b.starts_at, tz), end: f.time(b.ends_at, tz) })}
                      </span>
                      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Dot color={d.color} />
                        <span className={d.source === "default" ? "text-mute" : "font-semibold"}>{d.label}</span>
                        {d.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
                        {d.club && <Badge>{t("board.club")}</Badge>}
                        {d.detail && <span className="text-mute">{d.detail}</span>}
                        {d.place && (
                          <span className="inline-flex items-center gap-1 text-mute">
                            <Dot color={d.place.color} />
                            {d.place.name}
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}

type WeekBlock = BlockRow & { starts_at: string; ends_at: string };

/**
 * Groups board_week() rows into facility-local days. The rows come ordered by start, and every
 * day starts with a block at midnight, since board_week() splits blocks there.
 */
function weekDays(blocks: WeekBlock[], tz: string) {
  const days: { key: string; weekday: number; blocks: WeekBlock[] }[] = [];
  for (const b of blocks) {
    const key = localDayKey(b.starts_at, tz);
    if (days.at(-1)?.key !== key) days.push({ key, weekday: localWeekday(b.starts_at, tz), blocks: [] });
    days.at(-1)!.blocks.push(b);
  }
  return days;
}

function BlockCard({
  heading,
  block,
  when,
  oneOffLabel,
  clubLabel,
}: {
  heading: string;
  block: Block;
  when: string | null;
  oneOffLabel: string;
  clubLabel: string;
}) {
  return (
    <section
      className="room flex flex-col gap-1 p-4"
      style={{ "--c": block.color ?? undefined } as React.CSSProperties}
    >
      <h2 className="text-sm font-bold text-mute">{heading}</h2>
      <p className="flex flex-wrap items-center gap-2">
        <Dot color={block.color} />
        <span className="room-ink text-xl font-bold">{block.label}</span>
        {block.oneOff && <Badge tone="red">{oneOffLabel}</Badge>}
        {block.club && <Badge>{clubLabel}</Badge>}
      </p>
      {(block.detail || block.place) && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-mute">
          {block.detail && <span>{block.detail}</span>}
          {block.place && (
            <span className="inline-flex items-center gap-1">
              <Dot color={block.place.color} />
              {block.place.name}
            </span>
          )}
        </p>
      )}
      {when && <p className="text-sm font-semibold">{when}</p>}
    </section>
  );
}
