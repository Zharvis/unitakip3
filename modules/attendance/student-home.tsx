// Attendance's part of a Student account's Home (ADR 0012): for a Roll call taker (ADR 0008), the
// open Roll calls they can take, the same ones their Roll calls list shows (never one scoped to a
// Location), at the very top, each opening that Roll call. Anyone else, or a taker while none is
// open, gets no part.
import "server-only";
import Link from "next/link";
import { ArrowRight, ClipboardCheck } from "lucide-react";
import { canTakeRollCalls } from "@/lib/access";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { localDayKey } from "@/lib/time";
import { Card, btn } from "@/components/ui";
import { open } from "./roll-calls";

/** An open Roll call on Home: its title (or "Untitled roll call"), when it started, and its page. */
export type OpenRollCall = { id: number; title: string; startedAt: string; href: string };

async function loadOpen({ supabase, i18n: { t }, viewer }: StudentHomeContext): Promise<OpenRollCall[] | null> {
  if (!canTakeRollCalls(viewer)) return null;
  const rollCalls = await open(supabase);
  if (rollCalls.length === 0) return null;
  return rollCalls.map((rc) => ({
    id: rc.id,
    title: rc.title ?? t("attendance.untitled"),
    startedAt: rc.startedAt,
    href: `/attendance/${rc.id}`,
  }));
}

function OpenPart({ data, ctx: { i18n, now } }: { data: OpenRollCall[]; ctx: StudentHomeContext }) {
  const { t, f } = i18n;
  const today = localDayKey(now);
  return (
    <Card
      aria-labelledby="home-open-roll-calls"
      title={<span id="home-open-roll-calls">{t("attendance.hub.open", { count: data.length })}</span>}
      actions={
        <Link href="/attendance" className={btn.ghost} aria-label={t("attendance.nav.rollCalls")}>
          <ArrowRight aria-hidden className="rtl:-scale-x-100" />
        </Link>
      }
    >
      <ul className="flex flex-col gap-2">
        {data.map((rc) => (
          <li key={rc.id}>
            <Link href={rc.href} className={`${btn.secondary} w-full justify-start`}>
              <ClipboardCheck aria-hidden />
              <span className="min-w-0 truncate">
                {t("attendance.hub.continue", {
                  title: rc.title,
                  when: localDayKey(rc.startedAt) === today ? f.time(rc.startedAt) : f.dateTime(rc.startedAt),
                })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "open-roll-calls", column: "main", order: 10, load: loadOpen, Part: OpenPart }),
];
