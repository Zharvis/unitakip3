import Link from "next/link";
import { Suspense } from "react";
import { PencilLine, Undo2 } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, Notice, btn } from "@/components/ui";
import { localDayKey, localWeekday } from "@/lib/time";
import { MyWeekShell } from "./shell";
import { withdrawUniPlanSubmission } from "./actions";

export const generateMetadata = pageTitle("myWeek.title");

/**
 * My week: what a Student account sees (see docs/CONTEXT.md). Lives outside the staff layout,
 * with its own minimal header (./shell.tsx). RLS scopes every query to the student's own data, so board_at(),
 * board_next() and board_week() return only their rows.
 */
export default function MyWeekPage() {
  return (
    <Suspense fallback={<MyWeekShell />}>
      <MyWeek />
    </Suspense>
  );
}

type Block = {
  location_id: number;
  title: string | null;
  source: string; // 'exception' | 'uni_plan' | 'group' | 'default' (see board_at())
  group_id: number | null;
  ends_at: string | null;
};

type DescribedBlock = {
  /** The source: Uni, the group's name, the Exception's title, or Facility. */
  label: string;
  /** The entry's title, when it isn't the label. */
  detail: string | null;
  color: string | null;
  /** The location, when the label doesn't already name it. */
  place: { name: string; color: string | null } | null;
  oneOff: boolean;
};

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
    { data: latest },
  ] = await Promise.all([
      supabase.from("students").select("first_name, last_name, outside_paused").eq("id", studentId).single().then(check),
      supabase.from("app_settings").select("timezone, holiday_mode").single().then(check),
      supabase.from("locations").select("id, name, color, role").then(check),
      // Only the student's own groups are readable.
      supabase.from("groups").select("id, name, color").then(check),
      supabase.rpc("board_at", { p_at: at }).maybeSingle().then(check),
      supabase.rpc("board_next", { p_at: at }).maybeSingle().then(check),
      // The facility-local week (Monday to Sunday), one block per change, split at midnight.
      supabase.rpc("board_week", { p_at: at }).then(check),
      // The latest submission: pending, or how staff decided it.
      supabase
        .from("uni_plan_submissions")
        .select("id, status, submitted_at, reviewed_at, reason")
        .eq("student_id", studentId)
        .order("submitted_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(check),
    ]);
  const tz = settings.timezone;
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const groupById = new Map(groups.map((g) => [g.id, g]));

  /** The block's source label (Uni, the group's name, the Exception's title, Facility) and details. */
  function describe(b: Block): DescribedBlock {
    const location = locationById.get(b.location_id);
    const group = b.group_id !== null ? groupById.get(b.group_id) : undefined;
    const label =
      b.source === "group" ? (group?.name ?? b.title ?? "") : b.source === "exception" ? (b.title ?? "") : (location?.name ?? "");
    const detail = b.title && b.title !== label ? b.title : null;
    return {
      label,
      detail,
      color: (b.source === "group" ? group?.color : null) ?? location?.color ?? null,
      place: location && location.name !== label ? location : null,
      oneOff: b.source === "exception",
    };
  }

  const pending = latest?.status === "pending" ? latest : null;
  // Only confirmed and rejected submissions have a review time.
  const decision = latest?.reviewed_at
    ? {
        status: latest.status,
        values: { sent: f.dateTime(latest.submitted_at, tz), time: f.dateTime(latest.reviewed_at, tz) },
        reason: latest.reason,
      }
    : null;

  const name = t("common.fullName", { first: student.first_name, last: student.last_name });
  const paused = settings.holiday_mode ? "myWeek.pausedHoliday" : student.outside_paused ? "myWeek.pausedOutside" : null;

  return (
    <MyWeekShell name={name}>
      <h1 className="text-2xl font-bold tracking-[-0.01em]">{t("myWeek.title")}</h1>

      {paused && <Notice tone="amber">{t(paused)}</Notice>}

      {current.data && (
        <BlockCard
          heading={t("next.now")}
          block={describe(current.data)}
          when={current.data.ends_at && t("myWeek.until", { time: f.time(current.data.ends_at, tz) })}
          oneOffLabel={t("board.oneOff")}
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
        />
      ) : (
        <Card title={t("next.title")}>
          <Empty>{t("next.none")}</Empty>
        </Card>
      )}

      <Card
        title={
          <span className="flex items-center gap-2">
            {t("myWeek.uniPlan.title")}
            {pending && <Badge tone="amber">{t("myWeek.uniPlan.pending")}</Badge>}
          </span>
        }
        actions={
          <Link href="/my-week/uni-plan" className={btn.secondary}>
            <PencilLine aria-hidden />
            {t("myWeek.uniPlan.change")}
          </Link>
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
          <div className="flex flex-col gap-2">
            {decision?.status === "confirmed" && (
              <p className="text-sm font-semibold text-ok">{t("myWeek.uniPlan.confirmed", decision.values)}</p>
            )}
            {decision?.status === "rejected" && (
              <p className="text-sm font-semibold">
                {t("myWeek.uniPlan.rejected", decision.values)}
                {decision.reason && <> {t("myWeek.uniPlan.rejectedReason", { reason: decision.reason })}</>}
              </p>
            )}
            <p className="text-sm text-mute">{t("myWeek.uniPlan.note")}</p>
          </div>
        )}
      </Card>

      <h2 className="mt-2 text-base font-bold">{t("myWeek.week")}</h2>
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
                    <span className={b.source === "default" ? "text-mute" : "font-semibold"}>{d.label}</span>
                    {d.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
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
    </MyWeekShell>
  );
}

type WeekBlock = Block & { starts_at: string; ends_at: string };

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
}: {
  heading: string;
  block: DescribedBlock;
  when: string | null;
  oneOffLabel: string;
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
