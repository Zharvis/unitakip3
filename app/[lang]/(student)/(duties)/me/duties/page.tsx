import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { dutyPlanOverview, type OwnDuty } from "@/modules/duties/student-duties";
import { dutyAreaKey, dutyAreaHeading } from "@/modules/duties/duty-order";

export const generateMetadata = pageTitle("duties.my.title");

/**
 * Student Duties page (`/me/duties`): strictly read-only view of the whole active Duty plan for a
 * signed-in active Student account. Every active Duty type under its Duty area heading, with its
 * instructions (line breaks preserved) and the plain-text full names of the active Students on it,
 * or "Nobody assigned". The caller's own Duties and name are highlighted in place, and a line at
 * the top names them (with their partners), each linking down to its highlighted card; Reps sit in
 * their own section after the Duty areas, and a Rep the caller holds gets its own line.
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
  const overview = await dutyPlanOverview(supabase, i18n);

  if (!overview) {
    return (
      <Card>
        <Empty>{t("duties.my.noPlan")}</Empty>
      </Card>
    );
  }

  const { planTitle, publishedAt, ownDuties, ownReps, areas } = overview;

  return (
    <div className="flex flex-col gap-4">
      {/* Holding a Rep counts as having a Duty, so "no duty" shows only when the Student holds neither. */}
      {ownDuties.length === 0 && ownReps.length === 0 && (
        <p className="text-sm text-ink">{t("duties.my.noOwnDuty")}</p>
      )}
      {ownDuties.length > 0 && (
        <OwnLine label={t("duties.my.ownLabel", { count: ownDuties.length })} duties={ownDuties} />
      )}
      {ownReps.length > 0 && (
        <OwnLine label={t("duties.my.repLabel", { count: ownReps.length })} duties={ownReps} />
      )}

      {(planTitle || publishedAt) && (
        <p className="text-xs text-mute">
          {planTitle && <span className="font-semibold text-ink">{planTitle}</span>}
          {planTitle && publishedAt && " · "}
          {publishedAt && t("duties.my.planUpdated", { date: f.date(publishedAt) })}
        </p>
      )}

      {areas.map((area) => (
        <section key={dutyAreaKey(area)} aria-labelledby={`duty-area-${dutyAreaKey(area)}`} className="flex flex-col gap-3">
          <h2 id={`duty-area-${dutyAreaKey(area)}`} className="text-base font-bold text-ink-strong">
            {dutyAreaHeading(area, t)}
          </h2>
          {area.duties.map((duty) => (
            <Card
              key={duty.dutyTypeId}
              id={dutyCardId(duty.dutyTypeId)}
              className={duty.isMine ? "scroll-mt-20 ring-2 ring-pine" : ""}
            >
              <h3 className="text-base font-bold text-ink">{duty.dutyName}</h3>

              {duty.dutyDescription && (
                <p className="mt-1.5 whitespace-pre-line text-sm text-mute">{duty.dutyDescription}</p>
              )}

              <div className="mt-3 border-t border-line pt-3 text-sm">
                {duty.assignees.length === 0 ? (
                  <Empty>{t("duties.my.nobodyAssigned")}</Empty>
                ) : (
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-ink">
                    {duty.assignees.map((a, i) => (
                      <li key={i} className={a.isMe ? "inline-flex items-center gap-1.5 font-bold" : ""}>
                        {a.name}
                        {a.isMe && <Badge tone="pine">{t("duties.my.you")}</Badge>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>
          ))}
        </section>
      ))}
    </div>
  );
}

/** A line atop the page naming the caller's own Duties (or Reps), each linking to its card. */
async function OwnLine({ label, duties }: { label: string; duties: readonly OwnDuty[] }) {
  const { t, f } = await getI18n();
  return (
    <p className="text-sm text-ink">
      <span className="font-bold">{label}</span>{" "}
      {f.list(
        duties.map((duty) => (
          <span key={duty.dutyTypeId}>
            <a href={`#${dutyCardId(duty.dutyTypeId)}`} className="font-semibold text-pine-link hover:underline">
              {duty.dutyName}
            </a>
            {duty.partners.length > 0 && <> {t("duties.my.withPartners", { names: f.list(duty.partners) })}</>}
          </span>
        )),
      )}
    </p>
  );
}

/** The anchor of a Duty's card, which the own-Duties line links to. */
const dutyCardId = (dutyTypeId: number) => `duty-${dutyTypeId}`;
