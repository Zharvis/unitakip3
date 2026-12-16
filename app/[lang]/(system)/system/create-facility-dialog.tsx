"use client";

import { Plus } from "lucide-react";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/client";
import { createFacilityAction } from "./actions";

/** Button + Dialog for creating a new Facility with default platform seeds. */
export function CreateFacilityDialog() {
  const { t } = useI18n();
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
      </DialogForm>
    </DialogButton>
  );
}
