import "server-only";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card, Empty, btn } from "@/components/ui";
import type { StudentPanelProps } from "@/modules/registry";
import { dutyAreaHeading, dutyAreaKey, groupByDutyArea } from "../duty-order";
import { forStudentPanel } from "../plans";

/**
 * Duties' Student panel (ADR 0011), on the Student page: the Student's Duties on the active Duty
 * plan, by Duty type under its Duty area, with a link to that Duty plan. Read-only: Duties are
 * given out on the Duty plan itself. The page has already found the Student.
 */
export async function StudentPanel({ supabase, i18n, student }: StudentPanelProps) {
  const { t, f } = i18n;
  const result = await forStudentPanel(supabase, student.id);

  if (!result) {
    return (
      <Card title={t("duties.panel.title")}>
        <Empty>{t("duties.panel.noPlan")}</Empty>
      </Card>
    );
  }

  const { plan, duties } = result;
  const title = plan.title?.trim();
  const { groups, showHeaders } = groupByDutyArea(duties, (duty) => duty);

  return (
    <Card
      title={t("duties.panel.title")}
      actions={
        <Link href="/duties" className={btn.secondary}>
          {t("duties.panel.openPlan")}
          <ArrowRight className="rtl:rotate-180" aria-hidden />
        </Link>
      }
    >
      {(title || plan.publishedAt) && (
        <p className="mb-3 text-sm text-mute">
          {title && <span className="font-semibold text-ink">{title}</span>}
          {title && plan.publishedAt && " · "}
          {plan.publishedAt && (
            <time dateTime={plan.publishedAt}>{t("duties.panel.published", { date: f.date(plan.publishedAt) })}</time>
          )}
        </p>
      )}

      {duties.length === 0 ? (
        <Empty>{t("duties.panel.noDuties")}</Empty>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <section key={dutyAreaKey(group)} className="flex flex-col gap-1">
              {showHeaders && <h3 className="text-xs font-bold text-mute">{dutyAreaHeading(group, t)}</h3>}
              <ul className="flex flex-col divide-y divide-line text-sm">
                {group.items.map((duty) => (
                  <li key={duty.id} className="py-2 first:pt-0 last:pb-0">
                    <p className="font-semibold text-ink">{duty.name}</p>
                    {duty.description && <p className="mt-0.5 whitespace-pre-line text-mute">{duty.description}</p>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}
