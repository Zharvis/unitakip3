import { Fragment } from "react";
import { ArchiveRestore } from "lucide-react";
import { SubmitButton } from "@/components/action-form";
import {
  AddRow,
  EditorAction,
  EditorActions,
  EditorDeleteAction,
  EditorForm,
  EditorMoveAction,
  SettingsRow,
} from "@/components/settings-editor";
import {
  EntrySummary,
  SettingsEmpty,
  SettingsGroup,
  SettingsGroups,
  SettingsSubheading,
} from "@/components/settings-layout";
import { Badge } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { I18n } from "@/lib/i18n/core";
import type { SettingsSectionProps } from "@/modules/registry";
import { isFacilityAdminRole } from "@/lib/access";
import { DutyCode } from "../duty-code";
import { groupByDutyArea } from "../duty-order";
import * as catalog from "../duty-types";
import {
  addDutyArea,
  deleteDutyArea,
  deleteDutyType,
  moveDutyArea,
  moveDutyType,
  renameDutyArea,
  retireDutyType,
} from "./actions";
import { DutyTypeForm } from "./duty-type-form";
import { RetireDutyTypeButton } from "./retire-button";

/**
 * Duties' category of Settings, in two groups: the Duty areas (one of them the protected default)
 * and the Duty types, listed under their Duty area. Everyone reads them; admins change them behind
 * each row's Edit button (the Server Actions check it again).
 */
export async function DutiesSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t } = i18n;
  const isAdmin = isFacilityAdminRole(viewer.role);
  const [areas, types, counts] = await Promise.all([
    catalog.dutyAreas(supabase),
    catalog.dutyTypes(supabase),
    isAdmin ? catalog.dutyTypeAssignmentCounts(supabase) : Promise.resolve({} as catalog.DutyTypeAssignmentCounts),
  ]);

  const defaultArea = areas.find((a) => a.isDefault) ?? areas[0];
  const dutyCountByArea = new Map<number, number>();
  for (const entry of types) {
    if (entry.areaId === null) continue;
    dutyCountByArea.set(entry.areaId, (dutyCountByArea.get(entry.areaId) ?? 0) + 1);
  }
  const grouped = groupByDutyArea(types, (entry) => entry);
  // What admins get on a row; staff get none, so no Edit button.
  const adminOnly = (editor: React.ReactNode) => (isAdmin ? editor : undefined);

  return (
    <SettingsGroups>
      <SettingsGroup id="areas" title={t("duties.settings.areas")} description={t("duties.settings.areasNote")}>
        {areas.map((area, i) => {
          const dutyCount = dutyCountByArea.get(area.id) ?? 0;
          return (
            <SettingsRow
              key={area.id}
              id={`area-${area.id}`}
              editLabel={t("settings.editEntry", { name: area.name })}
              editor={adminOnly(
                <>
                  <EditorForm action={renameDutyArea}>
                    <input type="hidden" name="id" value={area.id} />
                    <AreaNameField t={t} defaultValue={area.name} />
                  </EditorForm>
                  <EditorActions>
                    <EditorMoveAction action={moveDutyArea} id={area.id} first={i === 0} last={i === areas.length - 1} />
                    {!area.isDefault && (
                      <EditorDeleteAction
                        label={t("duties.settings.delete")}
                        action={deleteDutyArea}
                        id={area.id}
                        confirm={
                          dutyCount === 0
                            ? t("duties.settings.deleteAreaConfirmEmpty", { name: area.name })
                            : t("duties.settings.deleteAreaConfirmMove", {
                                name: area.name,
                                count: dutyCount,
                                defaultArea: defaultArea?.name ?? "",
                              })
                        }
                      />
                    )}
                  </EditorActions>
                </>,
              )}
            >
              <EntrySummary>
                <span className="font-medium">{area.name}</span>
                {area.isDefault && <Badge tone="pine">{t("duties.settings.defaultArea")}</Badge>}
              </EntrySummary>
            </SettingsRow>
          );
        })}
        {isAdmin && (
          <AddRow
            id="add-area"
            label={t("duties.settings.addArea")}
            editor={
              <EditorForm action={addDutyArea} saveLabel={t("common.add")}>
                <AreaNameField t={t} placeholder={t("duties.settings.areaPlaceholder")} />
              </EditorForm>
            }
          />
        )}
      </SettingsGroup>

      <SettingsGroup id="types" title={t("duties.settings.types")} description={t("duties.settings.typesNote")}>
        {types.length === 0 && <SettingsEmpty>{t("duties.settings.noTypes")}</SettingsEmpty>}
        {grouped.groups.map((group) => (
          <Fragment key={group.areaId ?? "reps"}>
            {group.areaId === null ? (
              <SettingsSubheading>{t("duties.reps.heading")}</SettingsSubheading>
            ) : (
              areas.length > 1 && <SettingsSubheading>{group.areaName}</SettingsSubheading>
            )}
            {group.items.map((entry, i) => {
              const retired = entry.retiredAt !== null;
              return (
                <SettingsRow
                  key={entry.id}
                  id={`type-${entry.id}`}
                  editLabel={t("settings.editEntry", { name: entry.name })}
                  editor={adminOnly(
                    <>
                      <DutyTypeForm entry={entry} areas={areas} defaultAreaId={defaultArea?.id ?? entry.areaId ?? 0} />
                      <EditorActions>
                        <EditorMoveAction
                          action={moveDutyType}
                          id={entry.id}
                          first={i === 0}
                          last={i === group.items.length - 1}
                        />
                        {/* One form for both, so it outlives the swap and closes the editor on success. */}
                        <EditorAction action={retireDutyType}>
                          <input type="hidden" name="id" value={entry.id} />
                          <input type="hidden" name="retired" value={String(!retired)} />
                          {retired ? (
                            <SubmitButton variant="ghost">
                              <ArchiveRestore aria-hidden />
                              {t("duties.settings.restore")}
                            </SubmitButton>
                          ) : (
                            <RetireDutyTypeButton
                              name={entry.name}
                              activeCount={counts[entry.id]?.active ?? 0}
                              draftCount={counts[entry.id]?.draft ?? 0}
                            />
                          )}
                        </EditorAction>
                        {/* Blocked by the server once a plan references it. */}
                        <EditorDeleteAction
                          label={t("duties.settings.delete")}
                          action={deleteDutyType}
                          id={entry.id}
                          confirm={t("duties.settings.deleteTypeConfirm", { name: entry.name })}
                        />
                      </EditorActions>
                    </>,
                  )}
                >
                  <EntrySummary>
                    <DutyCode code={entry.code} tone={retired ? "retired" : "default"} />
                    <span className={`font-medium ${retired ? "text-mute" : ""}`}>{entry.name}</span>
                    {retired && <Badge>{t("duties.settings.retired")}</Badge>}
                  </EntrySummary>
                </SettingsRow>
              );
            })}
          </Fragment>
        ))}
        {isAdmin && defaultArea && (
          <AddRow
            id="add-type"
            label={t("duties.settings.addType")}
            editor={
              <DutyTypeForm areas={areas} defaultAreaId={defaultArea.id} existingCodes={types.map((e) => e.code)} />
            }
          />
        )}
      </SettingsGroup>
    </SettingsGroups>
  );
}

function AreaNameField({ t, defaultValue, placeholder }: { t: I18n["t"]; defaultValue?: string; placeholder?: string }) {
  return (
    <Field>
      <FieldLabel>{t("duties.settings.areaName")}</FieldLabel>
      <Input
        name="name"
        required
        maxLength={catalog.DUTY_AREA_NAME_MAX}
        defaultValue={defaultValue}
        placeholder={placeholder}
      />
    </Field>
  );
}
