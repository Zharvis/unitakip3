// Duties' part of a Student account's Home (ADR 0012), for now its Home tile's summary line (the
// student's own Duties, or "No duties assigned") in the side column, linking to the Duty plan.
// Temporary: the own-Duties part (#227) replaces it.
import "server-only";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { studentHomePart, type StudentHomeContext } from "@/lib/student-home";
import { Card, btn } from "@/components/ui";
import { hubSummary } from "./hub-summary";

type Summary = { line: string };

async function loadSummary({ supabase, i18n, viewer }: StudentHomeContext): Promise<Summary | null> {
  const summary = await hubSummary(supabase, i18n, viewer);
  return summary && { line: summary.line };
}

function SummaryPart({ data, ctx: { i18n } }: { data: Summary; ctx: StudentHomeContext }) {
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
      <p className="text-sm">{data.line}</p>
    </Card>
  );
}

export const studentHomeParts = [
  studentHomePart({ id: "duties-summary", column: "side", order: 10, load: loadSummary, Part: SummaryPart }),
];
