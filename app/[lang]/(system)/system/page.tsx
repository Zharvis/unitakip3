import Link from "next/link";
import { Suspense } from "react";
import { ChevronRight } from "lucide-react";
import { ListSkeleton } from "@/components/skeleton";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { requireSystemAdmin } from "@/lib/auth";
import { formatFacilityCode } from "@/lib/facility-code";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as system from "@/lib/system";
import { CreateFacilityDialog } from "./create-facility-dialog";

export const generateMetadata = pageTitle("system.facilities.title");

/**
 * System console landing page (`/system`): lists every Facility (name, active status, formatted
 * Facility code) and lets System admins create a new Facility.
 */
export default async function SystemFacilitiesPage() {
  const { t } = await getI18n();
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title={t("system.facilities.title")} />
          <ListSkeleton label={t("common.loading")} rows={4} />
        </>
      }
    >
      <FacilitiesContent />
    </Suspense>
  );
}

async function FacilitiesContent() {
  const [{ supabase }, { t }] = await Promise.all([requireSystemAdmin(), getI18n()]);
  const facilities = await system.listFacilities(supabase);

  return (
    <>
      <PageHeader title={t("system.facilities.title")}>
        <CreateFacilityDialog facilities={facilities} />
      </PageHeader>
      {facilities.length === 0 ? (
        <Empty>{t("system.facilities.empty")}</Empty>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {facilities.map((facility) => (
              <li key={facility.id}>
                <Link
                  href={`/system/facilities/${facility.publicId}`}
                  className="flex flex-wrap items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-hover"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-bold text-ink-strong">{facility.name}</span>
                      <Badge tone={facility.isActive ? "ok" : "neutral"}>
                        {t(facility.isActive ? "system.facilities.statusActive" : "system.facilities.statusInactive")}
                      </Badge>
                    </div>
                  </div>
                  <code className="rounded-[0.5rem] bg-sunken px-2.5 py-1 font-mono text-xs font-semibold tracking-wider text-ink">
                    {formatFacilityCode(facility.joinCode)}
                  </code>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-mute rtl:rotate-180" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
