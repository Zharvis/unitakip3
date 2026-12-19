"use client";

import { useState, useTransition } from "react";
import { ChevronDown, Copy, FilePlus, Plus } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { Toast, type ToastState } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { startDraft } from "./actions";

/** The most recent published plan (the active one, else the newest archived), offered as a start. */
export type LatestPlan = { id: number; label: string };

/** Starts a draft (a copy of the given plan, when one is given) and opens it; a failure shows as a toast. */
function useStartPlan() {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  const [toast, setToast] = useState<ToastState | null>(null);

  const onStart = (copyFromPlanId?: number) => {
    // The floating button stays pressable while this runs: one draft per press.
    if (pending) return;
    start(async () => {
      const form = new FormData();
      if (copyFromPlanId !== undefined) form.set("copyFromPlanId", String(copyFromPlanId));
      const res = await callAction(() => startDraft(null, form));
      if (res?.error) {
        const text = t.message(res.error);
        setToast((prev) => ({ id: (prev?.id ?? 0) + 1, tone: "error", text }));
      }
    });
  };
  return { pending, onStart, toast, clearToast: () => setToast(null) };
}

/**
 * Start new plan: a menu of an empty plan or a copy of the most recent plan (`latest`), or, with
 * no plan published yet, a button that starts an empty one. `className` hides it on a phone where
 * `StartPlanPageAction` stands in.
 */
export function StartPlanMenu({ latest, className }: { latest: LatestPlan | null; className?: string }) {
  const { t } = useI18n();
  const { pending, onStart, toast, clearToast } = useStartPlan();
  return (
    <>
      {latest ? (
        <Menu onAction={(value) => onStart(value === "latest" ? latest.id : undefined)}>
          <MenuTrigger variant="primary" disabled={pending} className={`group ${className ?? ""}`}>
            <Plus aria-hidden />
            <span>{t("duties.active.startNewRound")}</span>
            <ChevronDown aria-hidden className="!size-3.5 transition-transform group-data-open:rotate-180" />
          </MenuTrigger>
          <MenuContent>
            <MenuItem value="empty">
              <FilePlus aria-hidden />
              <span>{t("duties.active.startEmpty")}</span>
            </MenuItem>
            <MenuItem value="latest">
              <Copy aria-hidden />
              <span>{t("duties.active.startFromLatest", { plan: latest.label })}</span>
            </MenuItem>
          </MenuContent>
        </Menu>
      ) : (
        <Button variant="primary" className={className} disabled={pending} onClick={() => onStart()}>
          <Plus aria-hidden />
          {t("duties.active.startNewRound")}
        </Button>
      )}
      <Toast toast={toast} onClose={clearToast} />
    </>
  );
}

/**
 * The phone's floating button for the same, the main action when no draft is open: it asks
 * between an empty plan and a copy of `latest` in a dialog, or starts an empty plan when there is
 * none. It sits outside the card holding the page's own buttons (hidden on a phone), so a
 * failure's toast shows.
 */
export function StartPlanPageAction({ latest }: { latest: LatestPlan | null }) {
  const { t } = useI18n();
  const { onStart, toast, clearToast } = useStartPlan();
  const [choosing, setChoosing] = useState(false);
  usePageAction({
    key: "round",
    label: t("duties.active.startNewRound"),
    icon: <Plus />,
    order: 0,
    run: () => (latest ? setChoosing(true) : onStart()),
  });
  const choose = (copyFromPlanId?: number) => {
    setChoosing(false);
    onStart(copyFromPlanId);
  };
  return (
    <>
      {choosing && latest && (
        <Dialog title={t("duties.active.startNewRound")} onClose={() => setChoosing(false)} swipeToClose>
          <div className="flex flex-col gap-2">
            <Button variant="secondary" className="justify-start" onClick={() => choose()}>
              <FilePlus aria-hidden />
              {t("duties.active.startEmpty")}
            </Button>
            <Button variant="secondary" className="justify-start" onClick={() => choose(latest.id)}>
              <Copy aria-hidden />
              {t("duties.active.startFromLatest", { plan: latest.label })}
            </Button>
          </div>
        </Dialog>
      )}
      <Toast toast={toast} onClose={clearToast} />
    </>
  );
}
