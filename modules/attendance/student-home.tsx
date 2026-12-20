// Attendance's part of a Student account's Home (ADR 0012): for a Roll call taker (ADR 0008), the
// open Roll calls they can take, the same ones their Roll calls list shows (never one scoped to a
// Location), at the very top, each opening that Roll call and saying who else is Working on it. Anyone else, or a taker while none is
// open, gets no part.
import "server-only";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import { SummaryCard } from "@/components/summary-card";
import { btn } from "@/components/ui";
import { canTakeRollCalls } from "@/lib/access";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { WorkingOnLine } from "./components/working-on-line";
import { namesWorkingOn } from "./poll";
import { continueLabel, open } from "./roll-calls";

/**
 * An open Roll call on Home: its title (or "Untitled roll call"), when it started, its page, and
 * the names of the others Working on it, in order.
 */
export type OpenRollCall = { id: number; publicId: string; title: string; startedAt: string; href: string; workingOn: string[] };

async function loadOpen({ supabase, i18n: { t, f }, viewer }: StudentHomeContext): Promise<OpenRollCall[] | null> {
  if (!canTakeRollCalls(viewer)) return null;
  const rollCalls = await open(supabase);
  if (rollCalls.length === 0) return null;
  return rollCalls.map((rc) => ({
    id: rc.id,
    publicId: rc.publicId,
    title: rc.title ?? t("attendance.untitled"),
    startedAt: rc.startedAt,
    href: `/attendance/${rc.publicId}`,
    workingOn: namesWorkingOn(rc.workingOn, f.compare),
  }));
}

function OpenPart({ data, ctx: { i18n, now } }: { data: OpenRollCall[]; ctx: StudentHomeContext }) {
  const { t } = i18n;
  return (
    <SummaryCard
      id="open-roll-calls"
      title={t("attendance.hub.open", { count: data.length })}
      link={{ href: "/attendance", label: t("attendance.nav.rollCalls") }}
    >
      <ul className="flex flex-col gap-2">
        {data.map((rc) => (
          <li key={rc.id} className="flex flex-col gap-1">
            <Link href={rc.href} className={`${btn.secondary} w-full justify-start`}>
              <ClipboardCheck aria-hidden />
              <span className="min-w-0 truncate">{continueLabel(i18n, rc, now)}</span>
            </Link>
            <WorkingOnLine names={rc.workingOn} i18n={i18n} className="px-1" />
          </li>
        ))}
      </ul>
    </SummaryCard>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "open-roll-calls", column: "main", order: 10, load: loadOpen, Part: OpenPart }),
];
