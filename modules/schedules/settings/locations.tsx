import { Trash2 } from "lucide-react";
import type { getLocations } from "../data";
import type { I18n } from "@/lib/i18n/core";
import { SubmitButton } from "@/components/action-form";
import { ColorPicker } from "@/components/color-picker";
import { AddRow, EditorAction, EditorActions, EditorForm, SettingsRow } from "@/components/settings-editor";
import { EntrySummary, SettingsEmpty } from "@/components/settings-layout";
import { Badge, Dot, input, label } from "@/components/ui";
import { DEFAULT_LOCATION_COLOR } from "@/lib/color-swatches";
import { createLocation, deleteLocation, updateLocation } from "./location-actions";

type Location = Awaited<ReturnType<typeof getLocations>>[number];

/**
 * The rows of Settings' Locations group: every location with its colour. Admins rename and
 * recolour any of them, delete custom ones (the two system locations stay), and add new ones.
 */
export function LocationRows({ locations, isAdmin, t }: { locations: readonly Location[]; isAdmin: boolean; t: I18n["t"] }) {
  return (
    <>
      {locations.length === 0 && <SettingsEmpty>{t("locations.empty")}</SettingsEmpty>}
      {locations.map((l) => (
        <SettingsRow
          key={l.id}
          id={`location-${l.id}`}
          editLabel={t("settings.editEntry", { name: l.name })}
          editor={
            isAdmin ? (
              <>
                <EditorForm action={updateLocation}>
                  <input type="hidden" name="id" value={l.id} />
                  <LocationFields t={t} l={l} />
                </EditorForm>
                {!l.role && (
                  <EditorActions>
                    <EditorAction
                      action={deleteLocation}
                      confirm={t("locations.deleteConfirm", { name: l.name })}
                      className="ms-auto"
                    >
                      <input type="hidden" name="id" value={l.id} />
                      <SubmitButton variant="danger">
                        <Trash2 aria-hidden />
                        {t("locations.delete")}
                      </SubmitButton>
                    </EditorAction>
                  </EditorActions>
                )}
              </>
            ) : undefined
          }
        >
          <EntrySummary>
            <Dot color={l.color} />
            <span className="font-medium">{l.name}</span>
            {l.role && <Badge tone="blue">{t("locations.systemBadge", { role: t(`location.role.${l.role}`) })}</Badge>}
          </EntrySummary>
        </SettingsRow>
      ))}
      {isAdmin && (
        <AddRow
          id="add-location"
          label={t("locations.addTitle")}
          editor={
            <EditorForm action={createLocation} saveLabel={t("common.add")}>
              <LocationFields t={t} />
            </EditorForm>
          }
        />
      )}
    </>
  );
}

function LocationFields({ t, l }: { t: I18n["t"]; l?: { name: string; color: string | null } }) {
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
