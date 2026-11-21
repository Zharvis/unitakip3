import { Suspense } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { getLocations } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import type { I18n } from "@/lib/i18n/core";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, PageHeader, input, label } from "@/components/ui";
import { createLocation, deleteLocation, updateLocation } from "./actions";
import { ListSkeleton } from "@/components/skeleton";

export const generateMetadata = pageTitle("locations.title");

export default async function LocationsPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("locations.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} rows={5} />}>
        <LocationList />
      </Suspense>
    </>
  );
}

function LocationFields({
  t,
  l,
}: {
  t: I18n["t"];
  l?: { name: string; kind: string; address: string | null; color: string | null };
}) {
  return (
    <>
      <label className={label}>
        {t("common.name")}
        <input name="name" required defaultValue={l?.name} className={input} />
      </label>
      <label className={label}>
        {t("locations.type")}
        <select name="kind" defaultValue={l?.kind ?? "external"} className={input}>
          <option value="external">{t("locations.typeOption.external")}</option>
          <option value="internal">{t("locations.typeOption.internal")}</option>
        </select>
      </label>
      <label className={label}>
        {t("locations.address")}
        <input name="address" defaultValue={l?.address ?? ""} placeholder={t("common.optional")} className={input} />
      </label>
      <label className={label}>
        {t("common.colour")}
        <input name="color" type="color" defaultValue={l?.color ?? "#2563eb"} className={`${input} h-9 w-14 p-1`} />
      </label>
    </>
  );
}

async function LocationList() {
  const [{ supabase, staff }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const isAdmin = staff.role === "admin";
  const locations = await getLocations(supabase);

  return (
    <div className="flex flex-col gap-6">
      {isAdmin && (
        <Card title={t("locations.addTitle")}>
          <ActionForm action={createLocation} resetOnSuccess className="flex flex-wrap items-end gap-3">
            <LocationFields t={t} />
            <SubmitButton>
              <Plus aria-hidden />
              {t("common.add")}
            </SubmitButton>
          </ActionForm>
        </Card>
      )}

      <Card>
        <p className="mb-3 text-sm text-mute">
          {t.rich("locations.intro", { b: (chunks) => <strong>{chunks}</strong> })}
        </p>
        {locations.length === 0 ? (
          <Empty>{t("locations.empty")}</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {locations.map((l) =>
              isAdmin ? (
                <li key={l.id} className="flex flex-wrap items-end gap-3 py-3">
                  <ActionForm action={updateLocation} className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="id" value={l.id} />
                    <LocationFields t={t} l={l} />
                    <SubmitButton variant="secondary">
                      <Save aria-hidden />
                      {t("common.save")}
                    </SubmitButton>
                  </ActionForm>
                  {l.role ? (
                    <Badge tone="blue">{t(`location.role.${l.role}`)}</Badge>
                  ) : (
                    <ActionForm action={deleteLocation} confirm={t("locations.deleteConfirm", { name: l.name })}>
                      <input type="hidden" name="id" value={l.id} />
                      <SubmitButton variant="dangerIcon" title={t("locations.delete")}>
                        <Trash2 aria-hidden />
                      </SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ) : (
                <li key={l.id} className="flex items-center gap-2 py-2 text-sm">
                  <Dot color={l.color} />
                  <span className="font-medium">{l.name}</span>
                  <span className="text-mute">{t(`location.kind.${l.kind}`)}</span>
                  {l.address && <span className="text-mute">· {l.address}</span>}
                  {l.role && <Badge tone="blue">{t(`location.role.${l.role}`)}</Badge>}
                </li>
              ),
            )}
          </ul>
        )}
      </Card>
    </div>
  );
}
