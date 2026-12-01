"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { input, label } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import {
  DUTY_TYPE_CODE_MAX,
  DUTY_TYPE_DESCRIPTION_MAX,
  DUTY_TYPE_NAME_MAX,
  suggestDutyTypeCode,
  type DutyArea,
} from "../duty-types-validation";
import { addDutyType } from "./actions";

/**
 * Admin form to add a Duty type in Settings. Pre-selects the default Duty area and auto-suggests
 * a collision-free short code from the typed name until the Admin edits the Code field manually.
 */
export function AddDutyTypeForm({
  areas,
  defaultAreaId,
  existingCodes,
}: {
  areas: readonly DutyArea[];
  defaultAreaId: number;
  existingCodes: readonly string[];
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [areaId, setAreaId] = useState(String(defaultAreaId));

  const validAreaId = areas.some((a) => String(a.id) === areaId)
    ? areaId
    : String(defaultAreaId);

  function handleNameChange(nextName: string) {
    setName(nextName);
    if (!codeTouched) {
      setCode(suggestDutyTypeCode(nextName, existingCodes));
    }
  }

  function handleCodeChange(nextCode: string) {
    setCode(nextCode);
    setCodeTouched(true);
  }

  function handleSuccess() {
    setName("");
    setCode("");
    setCodeTouched(false);
    setDescription("");
    setAreaId(String(defaultAreaId));
  }

  return (
    <ActionForm
      action={addDutyType}
      onSuccess={handleSuccess}
      className="flex flex-col gap-3 border-t border-line pt-4 sm:max-w-xl"
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className={`${label} min-w-0 flex-1`}>
          {t("duties.settings.typeName")}
          <input
            name="name"
            required
            maxLength={DUTY_TYPE_NAME_MAX}
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder={t("duties.settings.typePlaceholder")}
            className={input}
          />
        </label>
        <label className={`${label} sm:w-24 sm:shrink-0`}>
          {t("duties.settings.code")}
          <input
            name="code"
            required
            maxLength={DUTY_TYPE_CODE_MAX}
            value={code}
            onChange={(e) => handleCodeChange(e.target.value)}
            autoCapitalize="characters"
            spellCheck={false}
            placeholder={t("duties.settings.codePlaceholder")}
            className={`${input} font-semibold uppercase sm:text-center`}
          />
        </label>
        <label className={`${label} sm:w-44 sm:shrink-0`}>
          {t("duties.settings.area")}
          <select
            name="areaId"
            value={validAreaId}
            onChange={(e) => setAreaId(e.target.value)}
            className={input}
          >
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={label}>
        {t("duties.settings.instructions")}
        <textarea
          name="description"
          rows={2}
          maxLength={DUTY_TYPE_DESCRIPTION_MAX}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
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
  );
}
