"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { usePageAction } from "@/components/page-actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n/client";
import { DutiesFilterFields, type DutiesFilterProps } from "./duties-toolbar";

/**
 * `/duties` filters behind a Filters button (with the number of filters set) that opens them in a
 * dialog; below `md` the button hides and the same dialog opens from a "Filters" page action.
 */
export function DutiesFilters(props: DutiesFilterProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  usePageAction({ key: "filter", label: t("duties.filters.open"), icon: <SlidersHorizontal />, order: 2, run: () => setOpen(true) });

  const active = [props.groupId !== null, props.search.trim() !== "", props.unassignedOnly, Boolean(props.showInactive)].filter(
    Boolean,
  ).length;

  return (
    <>
      <Tip label={t("duties.filters.open")}>
        <Button
          variant="secondary"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className={`max-md:hidden ${active > 0 ? "!text-pine" : ""}`}
        >
          <SlidersHorizontal aria-hidden />
          <span className="sr-only">{t("duties.filters.open")}</span>
          {active > 0 && (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-pine text-[0.6875rem] font-bold text-on-pine tabular-nums">
              {active}
            </span>
          )}
        </Button>
      </Tip>
      {open && (
        <Dialog title={t("duties.filters.open")} onClose={() => setOpen(false)} swipeToClose>
          <div className="flex flex-col gap-4">
            <DutiesFilterFields {...props} />
            <div className="flex justify-end">
              <Button variant="primary" data-autofocus onClick={() => setOpen(false)}>
                {t("common.done")}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
