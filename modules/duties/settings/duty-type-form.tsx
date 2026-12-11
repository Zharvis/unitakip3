"use client";

import { useState } from "react";
import { EditorForm } from "@/components/settings-editor";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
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
  const areaItems = areas.map((area) => ({ value: String(area.id), label: area.name }));

  return (
    <EditorForm action={entry ? updateDutyType : addDutyType} saveLabel={entry ? undefined : t("common.add")}>
      {entry && <input type="hidden" name="id" value={entry.id} />}
      <Field className="!min-w-48 flex-1">
        <FieldLabel>{t("duties.settings.typeName")}</FieldLabel>
        <Input
          name="name"
          required
          maxLength={DUTY_TYPE_NAME_MAX}
          defaultValue={entry?.name}
          onChange={(e) => !codeTouched && setCode(suggestDutyTypeCode(e.target.value, existingCodes))}
          placeholder={t("duties.settings.typePlaceholder")}
        />
      </Field>
      <Field className="w-24">
        <FieldLabel>{t("duties.settings.code")}</FieldLabel>
        <Input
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
          className="font-semibold uppercase"
        />
      </Field>
      <Field className="!min-w-40">
        <FieldLabel>{t("duties.settings.area")}</FieldLabel>
        <Select name="areaId" items={areaItems} defaultValue={String(entry?.areaId ?? defaultAreaId)}>
          <SelectTrigger />
          <SelectContent>
            {areaItems.map((area) => (
              <SelectItem key={area.value} value={area.value}>
                {area.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field className="w-full">
        <FieldLabel>{t("duties.settings.instructions")}</FieldLabel>
        <Textarea
          name="description"
          rows={3}
          maxLength={DUTY_TYPE_DESCRIPTION_MAX}
          defaultValue={entry?.description ?? ""}
          placeholder={t("duties.settings.instructionsPlaceholder")}
          className="resize-y"
        />
      </Field>
    </EditorForm>
  );
}
