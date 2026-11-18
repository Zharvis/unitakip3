import { Suspense } from "react";
import { LogOut } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { signOut } from "@/app/[lang]/login/actions";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Badge, Card, Dot, Empty, Notice, btn } from "@/components/ui";

export const generateMetadata = pageTitle("myWeek.title");

/**
 * My week: what a Student account sees (see docs/CONTEXT.md). Lives outside the staff layout,
 * with its own minimal header. RLS scopes every query to the student's own data, so board_at()
 * and board_next() return only their row.
 */
export default function MyWeekPage() {
  return (
    <Suspense fallback={<MyWeekShell />}>
      <MyWeek />
    </Suspense>
  );
}

function MyWeekShell({ name, children }: { name?: string; children?: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-30 bg-surface/90 shadow-[var(--shadow-bar)] backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-2.5">
          <span className="text-xl font-bold tracking-[-0.01em] text-pine">unitakip</span>
          {name && <span className="ms-auto truncate text-sm font-semibold">{name}</span>}
          <span className={`text-sm ${name ? "" : "ms-auto"}`}>
            <LanguageSwitcher />
          </span>
          {name && <SignOutButton />}
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 py-5">{children}</main>
    </>
  );
}

async function SignOutButton() {
  const { t } = await getI18n();
  return (
    <form action={signOut}>
      <button type="submit" className={`${btn.ghost} !px-2`} title={t("nav.signOut")}>
        <LogOut aria-hidden />
        <span className="sr-only">{t("nav.signOut")}</span>
      </button>
    </form>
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

  const [{ data: student }, { data: settings }, { data: locations }, { data: groups }, current, next] =
    await Promise.all([
      supabase.from("students").select("first_name, last_name, outside_paused").eq("id", studentId).single().then(check),
      supabase.from("app_settings").select("timezone, holiday_mode").single().then(check),
      supabase.from("locations").select("id, name, color, role").then(check),
      // Only the student's own groups are readable.
      supabase.from("groups").select("id, name, color").then(check),
      supabase.rpc("board_at", { p_at: at }).maybeSingle().then(check),
      supabase.rpc("board_next", { p_at: at }).maybeSingle().then(check),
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
    </MyWeekShell>
  );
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
