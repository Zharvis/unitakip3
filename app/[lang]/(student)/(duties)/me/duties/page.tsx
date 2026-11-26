import { Suspense } from "react";
import { Users } from "lucide-react";
import { ListSkeleton } from "@/components/skeleton";
import { Card, Empty, PageHeader } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { formatPartnerNames, myDuties } from "@/modules/duties/my-duties";

export const generateMetadata = pageTitle("duties.my.title");

/**
 * Student My duties page (`/me/duties`): strictly read-only view of the signed-in active Student
 * account's own Duties on the active Duty plan, with instructions (line breaks preserved) and the
 * plain-text full names of active co-assigned partners (omitted when assigned solo).
 */
export default async function MyDutiesPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("duties.my.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={3} />}>
        <MyDutiesContent />
      </Suspense>
    </>
  );
}

async function MyDutiesContent() {
  const [{ supabase }, i18n] = await Promise.all([requireStudent(), getI18n()]);
  const { t, f } = i18n;
  const duties = await myDuties(supabase);

  if (duties.length === 0) {
    return (
      <Card>
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-ink">{t("duties.my.empty")}</p>
          <Empty>{t("duties.my.emptyNote")}</Empty>
        </div>
      </Card>
    );
  }

  const { planTitle, publishedAt } = duties[0];

  return (
    <div className="flex flex-col gap-4">
      {(planTitle || publishedAt) && (
        <p className="text-xs text-mute">
          {planTitle && <span className="font-semibold text-ink">{planTitle}</span>}
          {planTitle && publishedAt && " · "}
          {publishedAt && t("duties.my.planUpdated", { date: f.date(publishedAt) })}
        </p>
      )}

      <div className="flex flex-col gap-3">
        {duties.map((duty) => {
          const partnerNames = formatPartnerNames(duty.partners, i18n);
          return (
            <Card key={duty.dutyTypeId}>
              <h2 className="text-base font-bold text-ink">{duty.dutyName}</h2>

              {duty.dutyDescription && (
                <p className="mt-1.5 whitespace-pre-line text-sm text-mute">{duty.dutyDescription}</p>
              )}

              {partnerNames.length > 0 && (
                <div className="mt-3 flex items-start gap-2 border-t border-line pt-3 text-sm">
                  <Users aria-hidden className="mt-0.5 size-4 shrink-0 text-mute" />
                  <p className="min-w-0 text-ink">
                    <span className="font-semibold text-mute">
                      {t("duties.my.partnersLabel", { count: partnerNames.length })}{" "}
                    </span>
                    <span>{f.list(partnerNames)}</span>
                  </p>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
