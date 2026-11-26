import { ArchiveRestore, ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, input, label } from "@/components/ui";
import type { I18n } from "@/lib/i18n/core";
import type { SettingsSectionProps } from "@/modules/registry";
import * as catalog from "../duty-types";
import { addDutyType, deleteDutyType, moveDutyType, retireDutyType, updateDutyType } from "./actions";
import { RetireDutyTypeButton } from "./retire-button";

/**
 * Duties' section of Settings: the ordered catalog of Duty types. Admins add, edit name and
 * optional plain-text instructions in place, reorder up/down, retire or restore, and delete
 * unused entries (each Server Action checks the admin role again); other staff read the list
 * read-only.
 */
export async function DutiesSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t } = i18n;
  const isAdmin = viewer.role === "admin";
  const [types, counts] = await Promise.all([
    catalog.dutyTypes(supabase),
    isAdmin ? catalog.dutyTypeAssignmentCounts(supabase) : Promise.resolve({} as catalog.DutyTypeAssignmentCounts),
  ]);

  return (
    <Card title={t("duties.settings.types")}>
      <p className="mb-3 text-sm text-mute">{t("duties.settings.typesNote")}</p>
      {types.length === 0 ? (
        <Empty>{t("duties.settings.noTypes")}</Empty>
      ) : (
        <ul className={`flex flex-col divide-y divide-line text-sm ${isAdmin ? "mb-4" : ""}`}>
          {types.map((entry, i) =>
            isAdmin ? (
              <AdminRow
                key={entry.id}
                t={t}
                entry={entry}
                first={i === 0}
                last={i === types.length - 1}
                activeCount={counts[entry.id]?.active ?? 0}
                draftCount={counts[entry.id]?.draft ?? 0}
              />
            ) : (
              <li key={entry.id} className="flex flex-col gap-1 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{entry.name}</span>
                  {entry.retiredAt && <Badge>{t("duties.settings.retired")}</Badge>}
                </div>
                {entry.description && (
                  <p className="whitespace-pre-line text-xs text-mute">{entry.description}</p>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {isAdmin ? (
        <ActionForm
          action={addDutyType}
          resetOnSuccess
          className="flex flex-col gap-3 border-t border-line pt-4 sm:max-w-xl"
        >
          <label className={label}>
            {t("duties.settings.typeName")}
            <input
              name="name"
              required
              maxLength={catalog.DUTY_TYPE_NAME_MAX}
              placeholder={t("duties.settings.typePlaceholder")}
              className={input}
            />
          </label>
          <label className={label}>
            {t("duties.settings.instructions")}
            <textarea
              name="description"
              rows={2}
              maxLength={catalog.DUTY_TYPE_DESCRIPTION_MAX}
              placeholder={t("duties.settings.instructionsPlaceholder")}
              className={`${input} resize-y`}
            />
          </label>
          <div>
            <SubmitButton>
              <Plus aria-hidden />
              {t("duties.settings.addType")}
            </SubmitButton>
          </div>
        </ActionForm>
      ) : (
        <p className="mt-4 text-sm text-mute">{t("settings.adminOnly")}</p>
      )}
    </Card>
  );
}

function AdminRow({
  t,
  entry,
  first,
  last,
  activeCount,
  draftCount,
}: {
  t: I18n["t"];
  entry: catalog.DutyType;
  first: boolean;
  last: boolean;
  activeCount: number;
  draftCount: number;
}) {
  const retired = entry.retiredAt !== null;
  return (
    <li className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-start">
      <ActionForm
        key={`${entry.name}\0${entry.description ?? ""}`}
        action={updateDutyType}
        className="flex min-w-0 flex-1 flex-col gap-2"
      >
        <input type="hidden" name="id" value={entry.id} />
        <div className="flex flex-wrap items-center gap-2">
          <input
            name="name"
            required
            maxLength={catalog.DUTY_TYPE_NAME_MAX}
            defaultValue={entry.name}
            aria-label={t("duties.settings.typeName")}
            className={`${input} min-w-0 flex-1 font-medium sm:max-w-xs`}
          />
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
