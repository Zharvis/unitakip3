import { Suspense } from "react";
import { ListSkeleton } from "@/components/skeleton";
import { PageHeader } from "@/components/ui";
import { requireSystemAdmin } from "@/lib/auth";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as system from "@/lib/system";
import { SystemAdminsView } from "./system-admins-view";

export const generateMetadata = pageTitle("system.admins.title");

/**
 * `/system/admins`: manage platform `system_admin`s and unassigned `pending` accounts.
 */
export default async function SystemAdminsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("system.admins.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={4} />}>
        <AdminsContent />
      </Suspense>
    </>
  );
}

async function AdminsContent() {
  const [{ supabase, user }] = await Promise.all([requireSystemAdmin()]);
  const { admins, unassignedPending } = await system.listAdminsAndUnassigned(supabase);
  return (
    <SystemAdminsView
      admins={admins}
      unassignedPending={unassignedPending}
      selfId={user.id}
    />
  );
}
