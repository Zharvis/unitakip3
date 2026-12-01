"use client";

import { useState } from "react";
import { EditorForm } from "@/components/settings-editor";
import { input, label } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import {
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  suggestDutyTypeCode,
  type DutyArea,
  type DutyType,
} from "../duty-types-validation";
import { addDutyType, updateDutyType } from "./actions";

/**
 * A Duty type's editor form in Settings: name, code, Duty area and instructions. Without `entry`
 * it adds a new one, with the default Duty area preselected and a collision-free code suggested
 * from the name until the Admin types a code of their own.
 */
export function DutyTypeForm({
  entry,
  areas,
  defaultAreaId,
  existingCodes = [],
}: {
  entry?: DutyType;
  areas: readonly DutyArea[];
  defaultAreaId: number;
  existingCodes?: readonly string[];
}) {
  const { t } = useI18n();
  const [code, setCode] = useState(entry?.code ?? "");
  // An existing code is the Admin's own: renaming doesn't replace it.
  const [codeTouched, setCodeTouched] = useState(entry !== undefined);

  return (
    <EditorForm action={entry ? updateDutyType : addDutyType} saveLabel={entry ? undefined : t("common.add")}>
      {entry && <input type="hidden" name="id" value={entry.id} />}
      <label className={`${label} min-w-48 flex-1`}>
        {t("duties.settings.typeName")}
        <input
          name="name"
          required
          maxLength={DUTY_TYPE_NAME_MAX}
          defaultValue={entry?.name}
          onChange={(e) => !codeTouched && setCode(suggestDutyTypeCode(e.target.value, existingCodes))}
          placeholder={t("duties.settings.typePlaceholder")}
          className={input}
        />
      </label>
      <label className={`${label} w-24`}>
        {t("duties.settings.code")}
        <input
          name="code"
          required
          maxLength={DUTY_TYPE_CODE_MAX}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setCodeTouched(true);
          }}
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={t("duties.settings.codePlaceholder")}
          className={`${input} font-semibold uppercase`}
        />
      </label>
      <label className={`${label} min-w-40`}>
        {t("duties.settings.area")}
        <select name="areaId" defaultValue={entry?.areaId ?? defaultAreaId} className={input}>
          {areas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
            </option>
          ))}
        </select>
      </label>
      <label className={`${label} w-full`}>
        {t("duties.settings.instructions")}
        <textarea
          name="description"
          rows={3}
          maxLength={DUTY_TYPE_DESCRIPTION_MAX}
          defaultValue={entry?.description ?? ""}
          placeholder={t("duties.settings.instructionsPlaceholder")}
          className={`${input} resize-y`}
        />
      </label>
    </EditorForm>
  );
}
