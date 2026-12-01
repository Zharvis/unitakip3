import { ArchiveRestore, ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, input, label } from "@/components/ui";
import type { I18n } from "@/lib/i18n/core";
import type { SettingsSectionProps } from "@/modules/registry";
import * as catalog from "../duty-types";
import {
  addDutyArea,
  deleteDutyArea,
  deleteDutyType,
  moveDutyArea,
  moveDutyType,
  renameDutyArea,
  retireDutyType,
  updateDutyType,
} from "./actions";
import { AddDutyTypeForm } from "./add-duty-type-form";
import { RetireDutyTypeButton } from "./retire-button";

/**
 * Duties' section of Settings:
 * 1. Duty areas card — ordered visual sections for Duty types, with one protected default area.
 * 2. Duty types card — ordered catalog grouped by Duty area, with inline area selection and
 *    within-area reordering. Admins edit (each Server Action checks admin role); staff read-only.
 */
export async function DutiesSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t } = i18n;
  const isAdmin = viewer.role === "admin";
  const [areas, types, counts] = await Promise.all([
    catalog.dutyAreas(supabase),
    catalog.dutyTypes(supabase),
    isAdmin
      ? catalog.dutyTypeAssignmentCounts(supabase)
      : Promise.resolve({} as catalog.DutyTypeAssignmentCounts),
  ]);

  const defaultArea = areas.find((a) => a.isDefault) ?? areas[0];
  const dutyCountByArea = new Map<number, number>();
  for (const entry of types) {
    dutyCountByArea.set(entry.areaId, (dutyCountByArea.get(entry.areaId) ?? 0) + 1);
  }

  const groupedTypes = catalog.groupByDutyArea(types, (entry) => entry);
  const showAreaHeadings = areas.length > 1;

  return (
    <div className="flex flex-col gap-6">
      <Card title={t("duties.settings.areas")}>
        <p className="mb-3 text-sm text-mute">{t("duties.settings.areasNote")}</p>
        <ul className={`flex flex-col divide-y divide-line text-sm ${isAdmin ? "mb-4" : ""}`}>
          {areas.map((area, i) => {
            const areaDutyCount = dutyCountByArea.get(area.id) ?? 0;
            return isAdmin ? (
              <AdminAreaRow
                key={area.id}
                t={t}
                area={area}
                dutyCount={areaDutyCount}
                defaultAreaName={defaultArea?.name ?? ""}
                first={i === 0}
                last={i === areas.length - 1}
              />
            ) : (
              <li key={area.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-medium">{area.name}</span>
                {area.isDefault && <Badge tone="pine">{t("duties.settings.defaultArea")}</Badge>}
                <Badge>{t("duties.settings.areaDutyCount", { count: areaDutyCount })}</Badge>
              </li>
            );
          })}
        </ul>
        {isAdmin ? (
          <ActionForm
            action={addDutyArea}
            resetOnSuccess
            className="flex flex-wrap items-end gap-3 border-t border-line pt-4"
          >
            <label className={label}>
              {t("duties.settings.areaName")}
              <input
                name="name"
                required
                maxLength={catalog.DUTY_AREA_NAME_MAX}
                placeholder={t("duties.settings.areaPlaceholder")}
                className={input}
              />
            </label>
            <SubmitButton>
              <Plus aria-hidden />
              {t("duties.settings.addArea")}
            </SubmitButton>
          </ActionForm>
        ) : (
          <p className="mt-4 text-sm text-mute">{t("settings.adminOnly")}</p>
        )}
      </Card>

      <Card id="types" title={t("duties.settings.types")} className="scroll-mt-20">
        <p className="mb-3 text-sm text-mute">{t("duties.settings.typesNote")}</p>
        {types.length === 0 ? (
          <Empty>{t("duties.settings.noTypes")}</Empty>
        ) : (
          <div className={`flex flex-col gap-4 ${isAdmin ? "mb-4" : ""}`}>
            {groupedTypes.groups.map((group) => (
              <section key={group.areaId} className="flex flex-col">
                {showAreaHeadings && (
                  <h4 className="mb-1 text-xs font-bold text-mute">{group.areaName}</h4>
                )}
                <ul className="flex flex-col divide-y divide-line text-sm">
                  {group.items.map((entry, i) =>
                    isAdmin ? (
                      <AdminTypeRow
                        key={entry.id}
                        t={t}
                        entry={entry}
                        areas={areas}
                        first={i === 0}
                        last={i === group.items.length - 1}
                        activeCount={counts[entry.id]?.active ?? 0}
                        draftCount={counts[entry.id]?.draft ?? 0}
                      />
                    ) : (
                      <li key={entry.id} className="flex flex-col gap-1 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={entry.retiredAt ? "neutral" : "pine"}>{entry.code}</Badge>
                          <span className={`font-medium ${entry.retiredAt ? "text-mute" : ""}`}>
                            {entry.name}
                          </span>
                          {entry.retiredAt && <Badge>{t("duties.settings.retired")}</Badge>}
                        </div>
                        {entry.description && (
                          <p className="whitespace-pre-line text-xs text-mute">
                            {entry.description}
                          </p>
                        )}
                      </li>
                    ),
                  )}
                </ul>
              </section>
            ))}
          </div>
        )}
        {isAdmin && defaultArea ? (
          <AddDutyTypeForm
            areas={areas}
            defaultAreaId={defaultArea.id}
            existingCodes={types.map((entry) => entry.code)}
          />
        ) : (
          !isAdmin && <p className="mt-4 text-sm text-mute">{t("settings.adminOnly")}</p>
        )}
      </Card>
    </div>
  );
}

function AdminAreaRow({
  t,
  area,
  dutyCount,
  defaultAreaName,
  first,
  last,
}: {
  t: I18n["t"];
  area: catalog.DutyArea;
  dutyCount: number;
  defaultAreaName: string;
  first: boolean;
  last: boolean;
}) {
  const deleteConfirm =
    dutyCount === 0
      ? t("duties.settings.deleteAreaConfirmEmpty", { name: area.name })
      : t("duties.settings.deleteAreaConfirmMove", {
          name: area.name,
          count: dutyCount,
          defaultArea: defaultAreaName,
        });

  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <ActionForm key={area.name} action={renameDutyArea} className="flex min-w-0 items-center gap-1">
        <input type="hidden" name="id" value={area.id} />
        <input
          name="name"
          required
          maxLength={catalog.DUTY_AREA_NAME_MAX}
          defaultValue={area.name}
          aria-label={t("duties.settings.areaName")}
          className={`${input} w-48 min-w-0 font-medium`}
        />
        <SubmitButton variant="ghostIcon" title={t("common.save")}>
          <Save aria-hidden />
        </SubmitButton>
      </ActionForm>
      {area.isDefault && <Badge tone="pine">{t("duties.settings.defaultArea")}</Badge>}
      <Badge>{t("duties.settings.areaDutyCount", { count: dutyCount })}</Badge>
      <div className="ms-auto flex items-center">
        <ActionForm action={moveDutyArea} className="flex items-center">
          <input type="hidden" name="id" value={area.id} />
          <SubmitButton
            name="direction"
            value="up"
            variant="ghostIcon"
            title={t("duties.settings.moveUp")}
            disabled={first}
          >
            <ArrowUp aria-hidden />
          </SubmitButton>
          <SubmitButton
            name="direction"
            value="down"
            variant="ghostIcon"
            title={t("duties.settings.moveDown")}
            disabled={last}
          >
            <ArrowDown aria-hidden />
          </SubmitButton>
        </ActionForm>
        {!area.isDefault && (
          <ActionForm action={deleteDutyArea} confirm={deleteConfirm}>
            <input type="hidden" name="id" value={area.id} />
            <SubmitButton variant="dangerIcon" title={t("duties.settings.delete")}>
              <Trash2 aria-hidden />
            </SubmitButton>
          </ActionForm>
        )}
      </div>
    </li>
  );
}

function AdminTypeRow({
  t,
  entry,
  areas,
  first,
  last,
  activeCount,
  draftCount,
}: {
  t: I18n["t"];
  entry: catalog.DutyType;
  areas: readonly catalog.DutyArea[];
  first: boolean;
  last: boolean;
  activeCount: number;
  draftCount: number;
}) {
  const retired = entry.retiredAt !== null;
  return (
    <li className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-start">
      <ActionForm
        key={`${entry.code}\0${entry.name}\0${entry.areaId}\0${entry.description ?? ""}`}
        action={updateDutyType}
        className="flex min-w-0 flex-1 flex-col gap-2"
      >
        <input type="hidden" name="id" value={entry.id} />
        <div className="flex flex-wrap items-center gap-2">
          <input
            name="code"
            required
            maxLength={catalog.DUTY_TYPE_CODE_MAX}
            defaultValue={entry.code}
            autoCapitalize="characters"
            spellCheck={false}
            aria-label={t("duties.settings.code")}
            placeholder={t("duties.settings.codePlaceholder")}
            className={`${input} w-20 shrink-0 text-center font-semibold uppercase`}
          />
          <input
            name="name"
            required
            maxLength={catalog.DUTY_TYPE_NAME_MAX}
            defaultValue={entry.name}
            aria-label={t("duties.settings.typeName")}
            className={`${input} min-w-0 flex-1 font-medium sm:max-w-xs`}
          />
          <select
            name="areaId"
            defaultValue={entry.areaId}
            aria-label={t("duties.settings.area")}
            className={`${input} w-auto sm:max-w-44`}
          >
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </select>
          {retired && <Badge>{t("duties.settings.retired")}</Badge>}
          <SubmitButton variant="ghostIcon" title={t("common.save")}>
            <Save aria-hidden />
          </SubmitButton>
        </div>
        <textarea
          name="description"
          rows={2}
          maxLength={catalog.DUTY_TYPE_DESCRIPTION_MAX}
          defaultValue={entry.description ?? ""}
          placeholder={t("duties.settings.instructionsPlaceholder")}
          aria-label={t("duties.settings.instructions")}
          className={`${input} w-full resize-y sm:max-w-xl`}
        />
      </ActionForm>

      <div className="flex shrink-0 items-center sm:pt-0.5">
        <ActionForm action={moveDutyType} className="flex items-center">
          <input type="hidden" name="id" value={entry.id} />
          <SubmitButton
            name="direction"
            value="up"
            variant="ghostIcon"
            title={t("duties.settings.moveUp")}
            disabled={first}
          >
            <ArrowUp aria-hidden />
          </SubmitButton>
          <SubmitButton
            name="direction"
            value="down"
            variant="ghostIcon"
            title={t("duties.settings.moveDown")}
            disabled={last}
          >
            <ArrowDown aria-hidden />
          </SubmitButton>
        </ActionForm>
        {retired ? (
          <ActionForm action={retireDutyType}>
            <input type="hidden" name="id" value={entry.id} />
            <input type="hidden" name="retired" value="false" />
            <SubmitButton variant="ghostIcon" title={t("duties.settings.restore")}>
              <ArchiveRestore aria-hidden />
            </SubmitButton>
          </ActionForm>
        ) : (
          <RetireDutyTypeButton
            id={entry.id}
            name={entry.name}
            activeCount={activeCount}
            draftCount={draftCount}
          />
        )}
        <ActionForm
          action={deleteDutyType}
          confirm={t("duties.settings.deleteTypeConfirm", { name: entry.name })}
        >
          <input type="hidden" name="id" value={entry.id} />
          <SubmitButton variant="dangerIcon" title={t("duties.settings.delete")}>
            <Trash2 aria-hidden />
          </SubmitButton>
        </ActionForm>
      </div>
    </li>
  );
}
