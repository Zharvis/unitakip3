"use client";

import { useRef, useState, useTransition } from "react";
import { Power } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { EditableCard } from "@/components/editable-card";
import { FacilityCodeControl } from "@/components/facility-code-control";
import { SettingSummary, SettingsGroup } from "@/components/settings-layout";
import { Toast, type ToastState } from "@/components/toast";
import { Badge } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/client";
import type { SystemFacility } from "@/lib/system";
import {
  regenerateFacilityCodeAction,
  renameFacilityAction,
  setFacilityActiveAction,
} from "./actions";

/**
 * Facility lifecycle controls in `/system/facilities/[id]`: rename via EditableCard,
 * activate/deactivate with ConfirmDialog, and view/copy/regenerate Facility code (`XXXX-XXXX`).
 * Hard-deleting a Facility is intentionally not offered.
 */
export function FacilityControls({ facility }: { facility: SystemFacility }) {
  const { t } = useI18n();
  const [confirmToggle, setConfirmToggle] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pending, startTransition] = useTransition();
  const toastId = useRef(0);

  const say = (tone: ToastState["tone"], text: string) =>
    setToast({ id: ++toastId.current, tone, text });

  const handleToggleActive = () => {
    const nextActive = !facility.isActive;
    startTransition(async () => {
      const res = await callAction(() => setFacilityActiveAction(facility.id, nextActive));
      if (res.error) {
        say("error", t.message(res.error));
        return;
      }
      say(
        "ok",
        t(nextActive ? "system.facilities.reactivatedToast" : "system.facilities.deactivatedToast"),
      );
    });
  };

  return (
    <>
      <EditableCard
        title={t("system.facilities.detailsTitle")}
        action={renameFacilityAction}
        view={<SettingSummary label={t("system.facilities.nameLabel")} value={facility.name} />}
      >
        <input type="hidden" name="id" value={facility.id} />
        <Field>
          <FieldLabel>{t("system.facilities.nameLabel")}</FieldLabel>
          <Input name="name" defaultValue={facility.name} required />
        </Field>
      </EditableCard>

      <SettingsGroup id="access" title={t("settings.facility.title")}>
        <div className="py-3.5">
          <SettingSummary
            label={t("system.facilities.statusLabel")}
            description={t(
              facility.isActive
                ? "system.facilities.statusNoteActive"
                : "system.facilities.statusNoteInactive",
            )}
            value={
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={facility.isActive ? "ok" : "neutral"}>
                  {t(
                    facility.isActive
                      ? "system.facilities.statusActive"
                      : "system.facilities.statusInactive",
                  )}
                </Badge>
                <Button
                  variant={facility.isActive ? "danger" : "secondary"}
                  disabled={pending}
                  onClick={() => setConfirmToggle(true)}
                >
                  <Power aria-hidden />
                  {t(facility.isActive ? "system.facilities.deactivate" : "system.facilities.reactivate")}
                </Button>
              </div>
            }
          />
        </div>
        <div className="py-3.5">
          <FacilityCodeControl
            label={t("system.facilities.codeLabel")}
            description={t("settings.facility.codeNote")}
            initialCode={facility.joinCode}
            onRegenerate={() => callAction(() => regenerateFacilityCodeAction(facility.id))}
            onNotify={say}
          />
        </div>
      </SettingsGroup>

      {confirmToggle && (
        <ConfirmDialog
          title={t(
            facility.isActive
              ? "system.facilities.confirmDeactivate"
              : "system.facilities.confirmReactivate",
            { name: facility.name },
          )}
          description={t(
            facility.isActive
              ? "system.facilities.confirmDeactivateNote"
              : "system.facilities.confirmReactivateNote",
          )}
          confirmLabel={t(
            facility.isActive ? "system.facilities.deactivate" : "system.facilities.reactivate",
          )}
          variant={facility.isActive ? "danger" : "primary"}
          onConfirm={handleToggleActive}
          onClose={() => setConfirmToggle(false)}
        />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
