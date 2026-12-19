"use client";

import { FacilityCodeControl } from "@/components/facility-code-control";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { regenerateFacilityCode } from "./facility-actions";

/**
 * Displays the active Facility's code formatted as `XXXX-XXXX` with Copy and Regenerate controls
 * (for `facility_admin` only). Regenerating confirms via ConfirmDialog and immediately invalidates
 * the previous code without affecting already-joined Users.
 */
export function FacilityCodeRow({ initialCode }: { initialCode: string }) {
  const { t } = useI18n();
  return (
    <FacilityCodeControl
      label={t("settings.facility.codeLabel")}
      description={t("settings.facility.codeNote")}
      initialCode={initialCode}
      onRegenerate={() => callAction(regenerateFacilityCode)}
    />
  );
}
