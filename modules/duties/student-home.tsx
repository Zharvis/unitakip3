// Duties' part of a Student account's Home (ADR 0012): the student's own Duties on the active Duty
// plan, in the side column, linking to the whole Duty plan at /me/duties. With no Duties (or no
// active Duty plan) it says "No duties" rather than disappearing.
import "server-only";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { HomePartCard } from "@/components/home-part-card";
import { Empty } from "@/components/ui";
import { myDuties, type MyDuty } from "./student-duties";

/** The student's own Duties in Duty order, and the text shown instead when there are none. */
type OwnDuties = { duties: MyDuty[]; empty: string | null };

async function loadOwnDuties({ supabase, i18n }: StudentHomeContext): Promise<OwnDuties> {
  const duties = await myDuties(supabase);
  return { duties, empty: duties.length === 0 ? i18n.t("duties.my.none") : null };
}

function OwnDutiesPart({ data, ctx: { i18n } }: { data: OwnDuties; ctx: StudentHomeContext }) {
  const { t } = i18n;
  return (
    <HomePartCard id="duties" title={t("duties.nav.myDuties")} link={{ href: "/me/duties", label: t("duties.my.title") }}>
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
    </HomePartCard>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "duties", column: "side", order: 10, load: loadOwnDuties, Part: OwnDutiesPart }),
];
