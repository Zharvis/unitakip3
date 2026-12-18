"use client";

// Where the plan editor's entry form appears: a sheet from the bottom edge of a phone (with a
// peeking state while an entry is only selected), a floating bar under the week on a wide screen.

import { useRef, useState } from "react";
import { ChevronUp, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DialogCloseIcon, DialogContent, DialogRoot, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/client";
import { swipeDismisses } from "@/lib/swipe";
import type { PlanEditorProps } from "@/modules/schedules/components/plan-editor";
import {
  DayChips,
  DayPresets,
  FormError,
  LengthChips,
  LocationChoice,
  OtherDaysChoice,
  TimeStepper,
  type EntryForm,
} from "@/modules/schedules/components/plan-entry-form";
import type { GridEntry } from "@/modules/schedules/components/weekly-plan";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tip } from "@/components/ui/tooltip";

type PanelProps = { form: EntryForm; props: PlanEditorProps };

const onSubmit = (form: EntryForm) => (e: React.FormEvent) => {
  e.preventDefault();
  if (form.canSave) form.save();
};

function TitleField({ form, props, className = "" }: PanelProps & { className?: string }) {
  const { t } = useI18n();
  return (
    <Input
      value={form.title}
      onValueChange={(value) => form.setTitle(value)}
      aria-label={t("common.title")}
      placeholder={props.titlePlaceholder ?? `${t("common.title")} (${t("common.optional")})`}
      className={className}
    />
  );
}

function DeleteButton({ form, className = "" }: { form: EntryForm; className?: string }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!form.editing) return null;
  return (
    <>
      <Tip label={t("common.delete")}>
        <Button
          variant="dangerIcon"
          onClick={() => setAsking(true)}
          disabled={form.pending}
          aria-label={t("common.delete")}
          className={className}
        >
          <Trash2 aria-hidden />
        </Button>
      </Tip>
      {asking && (
        <ConfirmDialog
          title={form.targets.length > 1 ? t("plan.deleteConfirmMany", { count: form.targets.length }) : t("plan.deleteConfirm")}
          confirmLabel={t("common.delete")}
          variant="danger"
          onConfirm={form.remove}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

function SaveButton({ form, className = "", autoFocus = false }: { form: EntryForm; className?: string; autoFocus?: boolean }) {
  const { t } = useI18n();
  return (
    <Button type="submit" variant="primary" data-autofocus={autoFocus ? "" : undefined} disabled={!form.canSave} className={className}>
      {form.editing ? t("common.save") : t("plan.addEntries", { count: Math.max(form.days.length, 1) })}
    </Button>
  );
}

/**
 * The entry form in a modal dialog: a sheet on the bottom edge of a phone, centred from
 * `sm`. Its handle and heading drag it down; past a distance or with a flick it closes.
 */
export function EntrySheet({ form, props }: PanelProps) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; at: number } | null>(null);

  const swipe = {
    onTouchStart: (e: React.TouchEvent<HTMLElement>) => {
      drag.current = e.touches.length === 1 ? { y: e.touches[0].clientY, at: e.timeStamp } : null;
    },
    onTouchMove: (e: React.TouchEvent<HTMLElement>) => {
      const el = sheet.current;
      if (!drag.current || !el) return;
      const dy = e.touches[0].clientY - drag.current.y;
      el.style.transition = "none";
      el.style.translate = dy > 0 ? `0 ${dy}px` : "";
    },
    onTouchEnd: (e: React.TouchEvent<HTMLElement>) => {
      const start = drag.current;
      const el = sheet.current;
      drag.current = null;
      if (el) el.style.translate = el.style.transition = "";
      if (start && swipeDismisses({ dy: e.changedTouches[0].clientY - start.y, ms: e.timeStamp - start.at })) form.close();
    },
  };

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open) form.close();
      }}
    >
      <DialogContent
        ref={sheet}
        variant="sheet"
        className="max-h-[92dvh] overflow-hidden transition-[translate] duration-200 ease-out motion-reduce:transition-none sm:max-w-md starting:translate-y-full sm:starting:translate-y-4"
      >
        <form onSubmit={onSubmit(form)} className="flex max-h-[92dvh] flex-col">
          <header {...swipe} className="flex shrink-0 touch-none flex-col px-4 pt-2 pb-1">
            <span aria-hidden className="mx-auto mb-1 h-1 w-9 rounded-full bg-line-strong sm:hidden" />
            <div className="flex items-center gap-2">
              <DialogTitle className="min-w-0 flex-1 text-base font-bold text-ink-strong">
                {form.editing ? t("plan.editEntry") : t("plan.newEntry")}
              </DialogTitle>
              <DialogCloseIcon />
            </div>
          </header>

          <ScrollArea className="flex-1" contentClassName="flex flex-col gap-4 px-4 py-3">
            <TitleField form={form} props={props} className="w-full !py-2.5 text-base" />
            <div className="grid grid-cols-2 gap-2">
              <TimeStepper form={form} which="start" size="lg" />
              <TimeStepper form={form} which="end" size="lg" />
              <div className="col-span-2">
                <LengthChips form={form} />
              </div>
            </div>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-xs font-bold text-mute">{form.editing ? t("plan.day") : t("plan.days")}</legend>
              <DayChips form={form} size="lg" />
              <DayPresets form={form} />
            </fieldset>
            <OtherDaysChoice form={form} />
            {props.locations && <LocationChoice form={form} locations={props.locations} />}
            <FormError form={form} />
          </ScrollArea>

          <footer className="flex shrink-0 items-center gap-2 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <DeleteButton form={form} className="size-11" />
            {/* Focus starts here, not on the (optional) title: no on-screen keyboard over the sheet. */}
            <SaveButton form={form} className="h-11 flex-1" autoFocus />
          </footer>
        </form>
      </DialogContent>
    </DialogRoot>
  );
}

/**
 * The top of the entry sheet, showing over the bottom edge while an entry is selected. Pulling it
 * up (or a tap) opens the sheet; pushing it down lets go of the entry. Not modal: the grid above
 * stays usable, so the entry's bottom edge can still be dragged.
 */
export function SheetPeek({
  entry,
  fallbackTitle,
  onOpen,
  onDismiss,
}: {
  entry: GridEntry;
  /** Shown for an entry without a title (its location's name). */
  fallbackTitle: string;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const { t, f } = useI18n();
  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  const settle = (el: HTMLElement) => {
    el.style.translate = el.style.transition = "";
  };
  return (
    <Button
      aria-label={t("plan.editEntry")}
      onClick={() => {
        // A pull already opened or dismissed it.
        if (!drag.current?.moved) onOpen();
        drag.current = null;
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const dy = e.clientY - drag.current.y;
        if (Math.abs(dy) > 6) drag.current.moved = true;
        e.currentTarget.style.transition = "none";
        // Follows the finger down; resists going up (the sheet itself takes over on release).
        e.currentTarget.style.translate = `0 ${dy > 0 ? dy : Math.max(dy, -48) / 2}px`;
      }}
      onPointerUp={(e) => {
        if (!drag.current?.moved) return;
        const dy = e.clientY - drag.current.y;
        settle(e.currentTarget);
        if (dy <= -24) onOpen();
        else if (dy >= 32) onDismiss();
      }}
      onPointerCancel={(e) => {
        drag.current = null;
        settle(e.currentTarget);
      }}
      className="fixed inset-x-0 bottom-0 z-50 flex cursor-pointer touch-none flex-col gap-1.5 rounded-t-[var(--radius-room)] bg-surface px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-start shadow-[var(--shadow-lift)] transition-[translate] duration-200 ease-out motion-reduce:transition-none starting:translate-y-full"
    >
      <span aria-hidden className="mx-auto h-1 w-9 rounded-full bg-line-strong" />
      <span className="flex items-center gap-3">
        <span className="min-w-0 flex-1 truncate text-base font-bold text-ink-strong">{entry.title || fallbackTitle}</span>
        <span className="shrink-0 text-sm font-semibold text-mute">
          {f.clock(entry.start_time)}–{f.clock(entry.end_time)}
        </span>
        <ChevronUp aria-hidden className="size-4 shrink-0 text-mute" />
      </span>
    </Button>
  );
}

/** The entry form as a bar floating over the bottom of the week grid. Not modal: the grid stays usable. */
export function EntryTray({ form, props }: PanelProps) {
  const { t } = useI18n();
  return (
    <form
      onSubmit={onSubmit(form)}
      aria-label={form.editing ? t("plan.editEntry") : t("plan.newEntry")}
      className="sticky bottom-4 z-20 flex flex-wrap items-end gap-2.5 rounded-[var(--radius-room)] bg-surface p-3 shadow-[var(--shadow-lift)]"
    >
      <TitleField form={form} props={props} className="min-w-40 flex-1" />
      <div className="grid w-72 grid-cols-2 gap-2">
        <TimeStepper form={form} which="start" />
        <TimeStepper form={form} which="end" />
      </div>
      <div className="flex w-72 flex-col gap-2">
        <DayChips form={form} />
        <OtherDaysChoice form={form} />
      </div>
      {props.locations && <LocationChoice form={form} locations={props.locations} />}
      <div className="ms-auto flex items-center gap-2">
        <DeleteButton form={form} />
        <Button variant="ghost" onClick={form.close}>
          {t("common.cancel")}
        </Button>
        <SaveButton form={form} />
      </div>
      <div className="basis-full empty:hidden">
        <FormError form={form} />
      </div>
    </form>
  );
}
