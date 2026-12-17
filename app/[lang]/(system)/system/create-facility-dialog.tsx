"use client";

import { useMemo } from "react";
import { Plus } from "lucide-react";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n/client";
import { createFacilityAction } from "./actions";

type CopySourceFacility = {
  id: number;
  name: string;
  isActive: boolean;
};

/** Button + Dialog for creating a new Facility with default platform seeds or a one-time settings copy. */
export function CreateFacilityDialog({
  facilities = [],
}: {
  facilities?: readonly CopySourceFacility[];
}) {
  const { t } = useI18n();
  const copySourceItems = useMemo(
    () => [
      { value: "", label: t("system.facilities.copyFromNone") },
      ...facilities.map((facility) => ({
        value: String(facility.id),
        label: facility.isActive
          ? facility.name
          : t("system.facilities.copyFromInactive", { name: facility.name }),
      })),
    ],
    [facilities, t],
  );

  return (
    <DialogButton
      label={t("system.facilities.new")}
      icon={<Plus aria-hidden />}
      title={t("system.facilities.createTitle")}
    >
      <DialogForm
        action={createFacilityAction}
        submit={
          <>
            <Plus aria-hidden />
            {t("system.facilities.createSubmit")}
          </>
        }
      >
        <Field>
          <FieldLabel>{t("system.facilities.nameLabel")}</FieldLabel>
          <Input
            name="name"
            required
            placeholder={t("system.facilities.namePlaceholder")}
            data-autofocus
          />
        </Field>
        <Field>
          <FieldLabel>{t("system.facilities.copyFromLabel")}</FieldLabel>
          <Select name="source_facility_id" items={copySourceItems} defaultValue="">
            <SelectTrigger />
            <SelectContent>
              {copySourceItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>{t("system.facilities.copyFromHint")}</FieldDescription>
        </Field>
      </DialogForm>
    </DialogButton>
  );
}
