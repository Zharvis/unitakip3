"use client";

// The title picker every start of a Roll call opens first (docs/modules/attendance.md, "Roll call"
// and "Roll call title"): New roll call wherever it is pressed, and Copy. It lists the active
// titles with the one whose usual time is nearest to now picked (./title-suggestion.ts), or none;
// nothing is created until a title is confirmed, and Cancel creates nothing. A title Used today is
// tagged; picked, it lists today's Roll calls under it (./used-today.tsx), and confirming then
// starts a new one anyway.
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import type { ActionState } from "@/lib/action";
import type { Message } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";
import { Badge, Notice } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { RadioGroup, RadioIndicator, RadioRow } from "@/components/ui/radio";
import type { TodayRollCall } from "../roll-calls";
import { suggestTitle } from "../title-suggestion";
import { UsedTodayWarning } from "./used-today";

export type PickerTitle = { id: number; name: string; usualTime: string | null; retiredAt: string | null };

/**
 * Render it while open. `onConfirm` starts the Roll call under the picked title; an error it
 * returns is shown and the picker stays open (on success the action navigates away). `now` fixes
 * the time the suggestion is for (tests); by default the time it opened. `usedToday`: today's Roll
 * calls under a title (roll-calls.ts, `usedToday`).
 */
export function TitlePicker({
  heading,
  titles,
  usedToday = [],
  onConfirm,
  onClose,
  now,
}: {
  heading: string;
  titles: readonly PickerTitle[];
  usedToday?: readonly TodayRollCall[];
  onConfirm: (titleId: number) => Promise<ActionState>;
  onClose: () => void;
  now?: Date;
}) {
  const { t } = useI18n();
  const active = titles.filter((tt) => tt.retiredAt === null);
  const [picked, setPicked] = useState<number | null>(() => suggestTitle(active, now));
  const [error, setError] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const usedUnder = (titleId: number | null) => usedToday.filter((rc) => rc.titleId === titleId);
  const warning = usedUnder(picked);

  const confirm = () => {
    if (pending) return;
    if (picked === null) return setError({ key: "attendance.errors.pickTitle" });
    setError(null);
    const titleId = picked;
    start(async () => {
      const res = await onConfirm(titleId);
      if (res?.error) setError(res.error);
    });
  };

  return (
    <Dialog title={heading} onClose={onClose}>
      {active.length === 0 ? (
        <p className="text-sm font-semibold text-warn">{t("attendance.start.noTitles")}</p>
      ) : (
        <RadioGroup
          aria-label={t("attendance.start.titleStep")}
          value={picked === null ? null : String(picked)}
          onValueChange={(value) => {
            if (value === null) return;
            setPicked(Number(value));
            setError(null);
          }}
          className="flex flex-col gap-1"
        >
          {active.map((title) => (
            <RadioRow
              key={title.id}
              value={String(title.id)}
              {...(title.id === picked && { "data-autofocus": "" })}
              className="group flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-sunken data-checked:bg-pine/10 data-checked:text-pine"
            >
              <span
                aria-hidden
                className="inline-flex size-4 shrink-0 items-center justify-center rounded-full shadow-[inset_0_0_0_1.5px_var(--line-strong)] group-data-checked:bg-pine group-data-checked:shadow-none"
              >
                <RadioIndicator className="size-1.5 rounded-full bg-on-pine" />
              </span>
              <span className="min-w-0 flex-1 truncate">{title.name}</span>
              {usedUnder(title.id).length > 0 && <Badge>{t("attendance.take.usedToday")}</Badge>}
            </RadioRow>
          ))}
        </RadioGroup>
      )}
      {warning.length > 0 && <UsedTodayWarning rollCalls={warning} />}
      {error && <Notice tone="danger">{t.message(error)}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        {active.length > 0 && (
          <Button variant="primary" onClick={confirm} aria-disabled={pending || undefined}>
            <Check aria-hidden />
            {t(warning.length > 0 ? "attendance.used.startAnyway" : "attendance.start.submit")}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
