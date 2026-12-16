"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Copy, LoaderCircle, RefreshCw } from "lucide-react";
import { SettingSummary } from "@/components/settings-layout";
import { Toast, type ToastState } from "@/components/toast";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { formatFacilityCode } from "@/lib/facility-code";
import { useI18n } from "@/lib/i18n/client";
import { regenerateFacilityCode } from "./facility-actions";

/**
 * Displays the active Facility's code formatted as `XXXX-XXXX` with Copy and Regenerate controls
 * (for `facility_admin` only). Regenerating confirms via ConfirmDialog and immediately invalidates
 * the previous code without affecting already-joined Users.
 */
export function FacilityCodeRow({ initialCode }: { initialCode: string }) {
  const { t } = useI18n();
  const [code, setCode] = useState(initialCode);
  const [seen, setSeen] = useState(initialCode);
  if (seen !== initialCode) {
    setSeen(initialCode);
    setCode(initialCode);
  }

  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pending, startTransition] = useTransition();
  const toastId = useRef(0);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const formatted = formatFacilityCode(code);

  const say = (tone: ToastState["tone"], text: string) => setToast({ id: ++toastId.current, tone, text });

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
      const res = await regenerateFacilityCode();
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

  return (
    <>
      <SettingSummary
        label={t("settings.facility.codeLabel")}
        description={t("settings.facility.codeNote")}
        value={
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-[0.5rem] bg-sunken px-2.5 py-1 font-mono text-sm font-semibold tracking-wider text-ink-strong">
              {formatted}
            </code>
            <Button variant="secondary" aria-label={t("settings.facility.copyCode")} onClick={() => void copyCode()}>
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              {copied ? t("settings.facility.copied") : t("settings.facility.copy")}
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => setConfirming(true)}>
              {pending ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <RefreshCw aria-hidden />}
              {t("settings.facility.regenerate")}
            </Button>
          </div>
        }
      />
      {confirming && (
        <ConfirmDialog
          title={t("settings.facility.confirmRegenerate")}
          description={t("settings.facility.confirmRegenerateNote")}
          confirmLabel={t("settings.facility.regenerate")}
          variant="danger"
          onConfirm={handleRegenerate}
          onClose={() => setConfirming(false)}
        />
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
