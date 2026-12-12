"use client";

import { Pin, PinOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import type { FairnessWindow } from "@/modules/duties/plans-model";
import type { FairnessSort, FairnessTallyModel } from "@/modules/duties/workspace-model";
import { DutiesDrawer } from "./duties-drawer";
import { FairnessPanel } from "./fairness-panel";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tip } from "@/components/ui/tooltip";

type SharedFairnessProps = {
  tally: FairnessTallyModel;
  window: FairnessWindow;
  onWindowChange: (next: FairnessWindow) => void;
  sort: FairnessSort;
  onSortChange: (next: FairnessSort) => void;
  highlightedDutyTypeId: number | null;
  onClose: () => void;
};

/** Sticky side-by-side Fairness Tally panel shown on wide screens (`xl+`) when pinned. */
export function PinnedFairnessAside({
  tally,
  window: fairnessWindow,
  onWindowChange,
  sort,
  onSortChange,
  highlightedDutyTypeId,
  onUnpin,
  onClose,
}: SharedFairnessProps & { onUnpin: () => void }) {
  const { t } = useI18n();

  return (
    <aside
      aria-label={t("duties.fairness.title")}
      className="flex min-w-0 flex-col overflow-hidden rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)] xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] print:hidden"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="text-sm font-bold text-ink-strong">{t("duties.fairness.title")}</h2>
        <div className="flex items-center gap-1">
          <Tip label={t("duties.fairness.unpin")}>
            <Button
              variant="ghostIcon"
              onClick={onUnpin}
              aria-label={t("duties.fairness.unpin")}
            >
              <PinOff aria-hidden />
            </Button>
          </Tip>
          <Tip label={t("common.close")}>
            <Button
              variant="ghostIcon"
              onClick={onClose}
              aria-label={t("common.close")}
              className="-me-1.5"
            >
              <X aria-hidden />
            </Button>
          </Tip>
        </div>
      </header>
      <ScrollArea className="flex-1" contentClassName="p-4">
        <FairnessPanel
          tally={tally}
          window={fairnessWindow}
          onWindowChange={onWindowChange}
          sort={sort}
          onSortChange={onSortChange}
          highlightedDutyTypeId={highlightedDutyTypeId}
          compact
        />
      </ScrollArea>
    </aside>
  );
}

/** On-demand fly-in Fairness Tally drawer (with optional Pin action on wide screens). */
export function FairnessDrawer({
  tally,
  window: fairnessWindow,
  onWindowChange,
  sort,
  onSortChange,
  highlightedDutyTypeId,
  canPin,
  onPin,
  onClose,
}: SharedFairnessProps & { canPin: boolean; onPin: () => void }) {
  const { t } = useI18n();

  return (
    <DutiesDrawer
      title={t("duties.fairness.title")}
      maxWidthClassName="sm:max-w-2xl lg:max-w-3xl"
      headerActions={
        canPin ? (
          <Tip label={t("duties.fairness.pin")}>
            <Button
              variant="ghostIcon"
              onClick={onPin}
              aria-label={t("duties.fairness.pin")}
            >
              <Pin aria-hidden />
            </Button>
          </Tip>
        ) : undefined
      }
      onClose={onClose}
    >
      <FairnessPanel
        tally={tally}
        window={fairnessWindow}
        onWindowChange={onWindowChange}
        sort={sort}
        onSortChange={onSortChange}
        highlightedDutyTypeId={highlightedDutyTypeId}
      />
    </DutiesDrawer>
  );
}
