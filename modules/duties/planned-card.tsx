import "server-only";
import { requireStaff } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { SummaryCard, SummaryRow, SummaryRows } from "@/components/summary-card";
import { plannedRounds } from "./plans";
import { planHref } from "./plans-model";

/**
 * The Duties page's way on to Scheduled plans (ADR 0018): the next one to publish itself, the
 * card's arrow opening the Taslak page's Scheduled publishing section. The page checks access itself.
 */
export async function PlannedCard() {
  const [{ supabase }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  const planned = await plannedRounds(supabase);
  const next = planned[0];
  return (
    <div className="mt-6 print:hidden">
      <SummaryCard
        id="planned"
        title={t("duties.planned.title")}
        link={{ href: "/duties/draft#planned", label: t("duties.planned.title") }}
      >
        {next ? (
          <SummaryRows>
            <SummaryRow href={planHref(next)} trailing={next.title ?? undefined}>
              <span className="truncate font-semibold">
                {t("duties.planned.next", {
                  round: t("duties.planned.label", { time: f.dateTime(next.publishedAt!) }),
                })}
              </span>
            </SummaryRow>
          </SummaryRows>
        ) : (
          <p className="text-sm text-mute">{t("duties.planned.empty")}</p>
        )}
      </SummaryCard>
    </div>
  );
}
