import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { DetailSkeleton } from "@/components/skeleton";
import { PageHeader, backLink } from "@/components/ui";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as catalog from "@/modules/duties/duty-types";
import * as plans from "@/modules/duties/plans";
import { PAST_ROUND_DEFAULT_TIME } from "@/modules/duties/plans-model";
import { recordPastRoundAction } from "../../actions";
import { PlanEditor } from "../../plan-editor/plan-editor";

export const generateMetadata = pageTitle("duties.pastRound.title");

/**
 * Record a past round (`/duties/archive/record`, ADR 0014, Ticket #246): an archived Duty plan for
 * a round from before the app, entered in the plan editor (empty or copied from a published plan)
 * and saved in one step. The shared draft and the active plan are untouched; nobody is notified.
 */
export default async function RecordPastRoundPage() {
  const { t } = await getI18n();
  return (
    <>
      <div className="mb-3">
        <Link href="/duties/archive" className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("duties.archive.back")}
        </Link>
      </div>
      <PageHeader title={t("duties.pastRound.title")} />
      <p className="-mt-2 mb-4 max-w-prose text-sm text-mute">{t("duties.pastRound.intro")}</p>
      <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
        <RecordPastRoundSection />
      </Suspense>
    </>
  );
}

async function RecordPastRoundSection() {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const [{ rounds, students }, dutyTypes, groups] = await Promise.all([
    plans.publishedRounds(supabase),
    catalog.dutyTypes(supabase),
    getGroups(supabase),
  ]);

  return (
    <PlanEditor
      rounds={rounds}
      dutyTypes={dutyTypes}
      students={students}
      groups={groups}
      initial={{ title: null, day: "", time: PAST_ROUND_DEFAULT_TIME, assignments: [] }}
      columnLabel={t("duties.pastRound.column")}
      saveLabel={t("duties.pastRound.save")}
      cancelHref="/duties/archive"
      onSave={recordPastRoundAction}
    />
  );
}
