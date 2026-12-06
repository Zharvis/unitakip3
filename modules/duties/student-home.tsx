// Duties' part of a Student account's Home (ADR 0012): the student's own Duties on the active Duty
// plan, in the side column, linking to the whole Duty plan at /me/duties. With no Duties (or no
// active Duty plan) it says "No duties" rather than disappearing.
import "server-only";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { Card, Empty, btn } from "@/components/ui";
import { myDuties, type MyDuty } from "./student-duties";

/** The student's own Duties in Duty order, and the text shown instead when there are none. */
type OwnDuties = { duties: MyDuty[]; empty: string | null };

async function loadOwnDuties({ supabase, i18n }: StudentHomeContext): Promise<OwnDuties> {
  const duties = await myDuties(supabase);
  return { duties, empty: duties.length === 0 ? i18n.t("duties.my.empty") : null };
}

function OwnDutiesPart({ data, ctx: { i18n } }: { data: OwnDuties; ctx: StudentHomeContext }) {
  const { t } = i18n;
  return (
    <Card
      aria-labelledby="home-duties"
      title={<span id="home-duties">{t("duties.nav.myDuties")}</span>}
      actions={
        <Link href="/me/duties" className={btn.ghost} aria-label={t("duties.my.title")}>
          <ArrowRight aria-hidden className="rtl:-scale-x-100" />
        </Link>
      }
    >
      {data.empty !== null ? (
        <Empty>{data.empty}</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-line text-sm">
          {data.duties.map((duty) => (
            <li key={duty.dutyTypeId} className="py-2 font-semibold text-ink first:pt-0 last:pb-0">
              {duty.dutyName}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "duties", column: "side", order: 10, load: loadOwnDuties, Part: OwnDutiesPart }),
];
