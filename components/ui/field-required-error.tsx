"use client";

import { FieldError as UiFieldError } from "@ui-sdk/react/field";
import { useI18n } from "@/lib/i18n/client";
import { cx } from "@/components/ui/cx";
import { FIELD_ERROR_CLASS } from "@/components/ui/field-error-class";

/**
 * Every Field's message for a required control left empty, in the page instead of the browser's
 * bubble: an error part in a field replaces the bubble, and shows only once a submit finds it empty.
 */
export function FieldRequiredError({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <UiFieldError match="valueMissing" className={cx(FIELD_ERROR_CLASS, className)}>
      {t("errors.fieldRequired")}
    </UiFieldError>
  );
}
