// Duties' part of staff Home (ADR 0016): the active Duty plan in brief, grouped by Duty area, with
// each Duty type's name and Students, linking to the Duties page. With no active Duty plan it
// says so and links to the draft. Never throws on an absent plan: the part always shows.
import "server-only";
import Link from "next/link";
import { staffHomePart, type StaffHomeContext } from "@/lib/staff-home";
import { SummaryCard } from "@/components/summary-card";
import { Empty } from "@/components/ui";
import { DutyAreas } from "./duty-areas";
import { activePlanWithStudents } from "./plans";
import { dutyTypes } from "./duty-types";
import { dutyPlanBrief, type BriefArea } from "./staff-home-model";

/** The active plan's areas, or null areas when no Duty plan is active. */
export type DutyPlanPart = { areas: BriefArea[] | null };

export async function loadDutyPlanPart({ supabase, i18n }: StaffHomeContext): Promise<DutyPlanPart> {
  const [active, types] = await Promise.all([activePlanWithStudents(supabase), dutyTypes(supabase)]);
  if (!active) return { areas: null };
  const { t, f } = i18n;
  return {
    areas: dutyPlanBrief({
      dutyTypes: types,
      assignments: active.assignments,
      students: active.students,
      fullName: (s) => t("common.fullName", { first: s.firstName, last: s.lastName }),
      compare: f.compare,
    }),
  };
}

function DutyPlanPartView({ data, ctx: { i18n } }: { data: DutyPlanPart; ctx: StaffHomeContext }) {
  const { t } = i18n;
  return (
    <SummaryCard id="duties" title={t("duties.home.title")} link={{ href: "/duties", label: t("duties.active.title") }}>
      {data.areas === null ? (
        <Empty>
          <Link href="/duties/draft" className="font-semibold underline">
            {t("duties.home.noActivePlan")}
          </Link>
        </Empty>
      ) : data.areas.length === 0 ? (
        <Empty>{t("duties.active.noActiveTypes")}</Empty>
      ) : (
        <DutyAreas
          areas={data.areas}
          labels={{ inactive: t("duties.badges.inactive"), nobody: t("duties.home.nobody"), reps: t("duties.reps.heading") }}
        />
      )}
    </SummaryCard>
  );
}

export const staffHomeParts = [
  staffHomePart({ id: "duties", order: 50, load: loadDutyPlanPart, Part: DutyPlanPartView }),
];
