import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { DetailSkeleton } from "@/components/skeleton";
import { Badge, PageHeader, backLink } from "@/components/ui";
import { parsePublicId } from "@/lib/action";
import { requireSystemAdmin } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as system from "@/lib/system";
import { FacilityControls } from "./facility-controls";
import { FacilityUsers } from "./facility-users";

export const generateMetadata = pageTitle("system.facilities.title");

type Props = PageProps<"/[lang]/system/facilities/[id]">;

/**
 * Facility detail page in `/system/facilities/[id]`: rename, activate/deactivate, view/copy/rotate
 * Facility code, and Facility admin recovery + pending User removal (name, email, role only).
 */
export default async function SystemFacilityDetailPage({ params }: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <FacilityDetail params={params} />
    </Suspense>
  );
}

async function FacilityDetail({ params }: Pick<Props, "params">) {
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const [{ supabase }, { t }] = await Promise.all([requireSystemAdmin(), getI18n()]);

  const facility = await system.getFacilityByPublicId(supabase, publicId);
  if (!facility) notFound();

  const users = await system.listFacilityUsers(supabase, facility.id);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <Link href="/system" className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("system.facilities.backToList")}
        </Link>
      </div>

      <PageHeader title={facility.name}>
        <Badge tone={facility.isActive ? "ok" : "neutral"}>
          {t(facility.isActive ? "system.facilities.statusActive" : "system.facilities.statusInactive")}
        </Badge>
      </PageHeader>

      <FacilityControls facility={facility} />
      <FacilityUsers facilityId={facility.id} facilityName={facility.name} users={users} />
    </div>
  );
}
