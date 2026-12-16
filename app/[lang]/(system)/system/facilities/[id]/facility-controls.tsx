"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Copy, LoaderCircle, Power, RefreshCw } from "lucide-react";
import { EditableCard } from "@/components/editable-card";
import { SettingSummary, SettingsGroup } from "@/components/settings-layout";
import { Toast, type ToastState } from "@/components/toast";
import { Badge } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatFacilityCode } from "@/lib/facility-code";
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
  const [code, setCode] = useState(facility.joinCode);
  const [seenCode, setSeenCode] = useState(facility.joinCode);
  if (seenCode !== facility.joinCode) {
    setSeenCode(facility.joinCode);
    setCode(facility.joinCode);
  }

  const [copied, setCopied] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pending, startTransition] = useTransition();
  const toastId = useRef(0);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const say = (tone: ToastState["tone"], text: string) =>
    setToast({ id: ++toastId.current, tone, text });

  const formatted = formatFacilityCode(code);

  const copyCode = async () => {
    try {
      await navigator.clipboard?.writeText(formatted);
      setCopied(true);
    } catch {
      say("error", t("errors.generic"));
    }
  };

  const handleRegenerate = () => {
    startTransition(async () => {
      const res = await regenerateFacilityCodeAction(facility.id);
      if (res.error) {
        say("error", t.message(res.error));
        return;
      }
      if (res.code) {
        setCode(res.code);
        setCopied(false);
        say("ok", t("settings.facility.regeneratedToast"));
      }
    });
  };

  const handleToggleActive = () => {
    const nextActive = !facility.isActive;
    startTransition(async () => {
      const res = await setFacilityActiveAction(facility.id, nextActive);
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
          <SettingSummary
            label={t("system.facilities.codeLabel")}
            description={t("settings.facility.codeNote")}
            value={
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded-[0.5rem] bg-sunken px-2.5 py-1 font-mono text-sm font-semibold tracking-wider text-ink-strong">
                  {formatted}
                </code>
                <Button
                  variant="secondary"
                  aria-label={t("settings.facility.copyCode")}
                  onClick={() => void copyCode()}
                >
                  {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                  {copied ? t("settings.facility.copied") : t("settings.facility.copy")}
                </Button>
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => setConfirmRegen(true)}
                >
                  {pending ? (
                    <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
                  ) : (
                    <RefreshCw aria-hidden />
                  )}
                  {t("settings.facility.regenerate")}
                </Button>
              </div>
            }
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

      {confirmRegen && (
        <ConfirmDialog
          title={t("settings.facility.confirmRegenerate")}
          description={t("settings.facility.confirmRegenerateNote")}
          confirmLabel={t("settings.facility.regenerate")}
          variant="danger"
          onConfirm={handleRegenerate}
          onClose={() => setConfirmRegen(false)}
        />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
