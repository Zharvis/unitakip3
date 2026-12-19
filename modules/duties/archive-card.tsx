import "server-only";
import { requireStaff } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { SummaryCard, SummaryRow, SummaryRows } from "@/components/summary-card";
import { archivedPlans } from "./plans";
import { formatRoundTitle, planHref } from "./plans-model";

/** How many archived rounds the card lists. */
const LISTED = 3;

/**
 * The Duties page's way on to the Archive (ADR 0016): the last few archived rounds with the number
 * of students each assigned, the card's arrow opening the archive and each row its round (`/duties/archive/<publicId>`). (The Draft is
 * reached through the draft banner.) The page checks access itself.
 */
export async function ArchiveCard() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  // All archived rounds are read, then 3 shown: a round's number counts every published round.
  // It costs the Duties page nothing extra: `archivedPlans` shares the page's own read of the rounds.
  const archived = await archivedPlans(supabase);
  return (
    <div className="mt-6 print:hidden">
      <SummaryCard id="archive" title={t("duties.nav.archive")} link={{ href: "/duties/archive", label: t("duties.nav.archive") }}>
        {archived.length === 0 ? (
          <p className="text-sm text-mute">{t("duties.archive.empty")}</p>
        ) : (
          <SummaryRows>
            {archived.slice(0, LISTED).map((item) => (
              <SummaryRow
                key={item.plan.id}
                href={planHref(item.plan)}
                trailing={t("duties.archive.studentCount", { count: item.assignedStudentCount })}
              >
                <span className="truncate font-semibold">{formatRoundTitle(item.plan, item.roundNumber, f.date, f.number)}</span>
              </SummaryRow>
            ))}
          </SummaryRows>
        )}
      </SummaryCard>
    </div>
  );
}
