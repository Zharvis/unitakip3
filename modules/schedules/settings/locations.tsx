import { Plus, Save, Trash2 } from "lucide-react";
import { getLocations } from "../data";
import type { I18n } from "@/lib/i18n/core";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ColorPicker } from "@/components/color-picker";
import { Badge, Card, Dot, Empty, input, label } from "@/components/ui";
import { DEFAULT_LOCATION_COLOR } from "@/lib/color-swatches";
import { ScrollToHash } from "@/components/scroll-to-hash";
import { createLocation, deleteLocation, updateLocation } from "./location-actions";

/**
 * The Locations section of Settings: every location with its colour, editable by admins (the two
 * system locations can be renamed and recoloured, not deleted), and a row to add one.
 */
export async function LocationsSection({
  supabase,
  isAdmin,
  t,
  className = "",
}: {
  supabase: Parameters<typeof getLocations>[0];
  isAdmin: boolean;
  t: I18n["t"];
  className?: string;
}) {
  const locations = await getLocations(supabase);
  return (
    // The id is the target of /settings#locations (old /locations links redirect there).
    <div id="locations" className={`scroll-mt-20 ${className}`}>
    <ScrollToHash id="locations" />
    <Card title={t("locations.title")}>
      <p className="mb-3 text-sm text-mute">
        {t.rich("locations.intro", { b: (chunks) => <strong>{chunks}</strong> })}
      </p>
      {locations.length === 0 ? (
        <Empty>{t("locations.empty")}</Empty>
      ) : (
        <ul className={`flex flex-col divide-y divide-line ${isAdmin ? "mb-4" : ""}`}>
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
                {l.role && <Badge tone="blue">{t(`location.role.${l.role}`)}</Badge>}
              </li>
            ),
          )}
        </ul>
      )}
      {isAdmin && (
        <div className="border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-bold">{t("locations.addTitle")}</h3>
          <ActionForm action={createLocation} resetOnSuccess className="flex flex-wrap items-end gap-3">
            <LocationFields t={t} />
            <SubmitButton>
              <Plus aria-hidden />
              {t("common.add")}
            </SubmitButton>
          </ActionForm>
        </div>
      )}
    </Card>
    </div>
  );
}

function LocationFields({
  t,
  l,
}: {
  t: I18n["t"];
  l?: { name: string; color: string | null };
}) {
  return (
    <>
      <label className={label}>
        {t("common.name")}
        <input name="name" required defaultValue={l?.name} className={input} />
      </label>
      <label className={label}>
        {t("common.colour")}
        <ColorPicker defaultValue={l?.color ?? DEFAULT_LOCATION_COLOR} />
      </label>
    </>
  );
}
