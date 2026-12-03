import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { dutyPlanOverview, formatAssignees, hasOwnDuty } from "@/modules/duties/plan-overview";

export const generateMetadata = pageTitle("duties.my.title");

/**
 * Student Duties page (`/me/duties`): strictly read-only view of the whole active Duty plan for a
 * signed-in active Student account. Every active Duty type under its Duty area heading, with its
 * instructions (line breaks preserved) and the plain-text full names of the active Students on it,
 * or "Nobody assigned". The caller's own Duties and name are highlighted in place.
 */
export default async function DutiesPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("duties.my.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
        <DutiesContent />
      </Suspense>
    </>
  );
}

async function DutiesContent() {
  const [{ supabase }, i18n] = await Promise.all([requireStudent(), getI18n()]);
  const { t, f } = i18n;
  const overview = await dutyPlanOverview(supabase);

  if (!overview) {
    return (
      <Card>
        <Empty>{t("duties.my.noPlan")}</Empty>
      </Card>
    );
  }

  const { planTitle, publishedAt, areas } = overview;

  return (
    <div className="flex flex-col gap-4">
      {(planTitle || publishedAt) && (
        <p className="text-xs text-mute">
          {planTitle && <span className="font-semibold text-ink">{planTitle}</span>}
          {planTitle && publishedAt && " · "}
          {publishedAt && t("duties.my.planUpdated", { date: f.date(publishedAt) })}
        </p>
      )}

      {!hasOwnDuty(overview) && <p className="text-sm text-ink">{t("duties.my.noOwnDuty")}</p>}

      {areas.map((area) => (
        <section key={area.areaId} aria-labelledby={`duty-area-${area.areaId}`} className="flex flex-col gap-3">
          <h2 id={`duty-area-${area.areaId}`} className="text-sm font-bold tracking-wide text-mute uppercase">
            {area.areaName}
          </h2>
          {area.duties.map((duty) => {
            const assignees = formatAssignees(duty.assignees, i18n);
            const mine = assignees.some((a) => a.isMe);
            return (
              <Card key={duty.dutyTypeId} className={mine ? "ring-2 ring-pine" : ""}>
                <h3 className="text-base font-bold text-ink">{duty.dutyName}</h3>

                {duty.dutyDescription && (
                  <p className="mt-1.5 whitespace-pre-line text-sm text-mute">{duty.dutyDescription}</p>
                )}

                <div className="mt-3 border-t border-line pt-3 text-sm">
                  {assignees.length === 0 ? (
                    <Empty>{t("duties.my.nobodyAssigned")}</Empty>
                  ) : (
                    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-ink">
                      {assignees.map((a, i) => (
                        <li key={i} className={a.isMe ? "inline-flex items-center gap-1.5 font-bold" : ""}>
                          {a.name}
                          {a.isMe && <Badge tone="pine">{t("duties.my.you")}</Badge>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            );
          })}
        </section>
      ))}
    </div>
  );
}
