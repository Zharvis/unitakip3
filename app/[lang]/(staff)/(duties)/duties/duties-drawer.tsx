"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { btn } from "@/components/ui";
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useI18n } from "@/lib/i18n/client";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tip } from "@/components/ui/tooltip";

/**
 * Reusable fly-in side drawer for Duties panels (Coverage, Fairness, Current Round preview): render
 * it while it is open.
 *
 * - On phones (`< sm`): bottom sheet with a grip; dragging it down closes it.
 * - From `sm`: end-aligned full-height side panel over `bg-scrim`.
 * - Escape, a press on the backdrop and the close button call `onClose`; focus then goes back to
 *   what had it before.
 * - Exposes `headerActions` so downstream panels (#151, #152) can place a Pin toggle cleanly.
 */
export function DutiesDrawer({
  title,
  subtitle,
  headerActions,
  maxWidthClassName = "sm:max-w-md",
  onClose,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  maxWidthClassName?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  // Decided as it opens: the drawer comes from one edge for as long as it is open.
  const [side] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(width >= 40rem)").matches ? ("end" as const) : ("bottom" as const),
  );

  return (
    <Drawer
      open
      side={side}
      // In <body>, outside the app shell, which the print styles hide to print a sheet in this drawer.
      container={typeof document === "undefined" ? undefined : document.body}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DrawerBackdrop />
      <DrawerContent className={maxWidthClassName}>
        <div className="hidden justify-center pt-2 pb-1 group-data-[side=bottom]/drawer:flex" aria-hidden>
          <span className="h-1 w-9 rounded-full bg-line-strong" />
        </div>

        <header className="flex shrink-0 items-start gap-2 border-b border-line px-4 py-3 sm:px-5 sm:py-4">
          <div className="min-w-0 flex-1">
            <DrawerTitle className="text-base font-bold text-ink-strong">{title}</DrawerTitle>
            {subtitle && <p className="mt-0.5 text-xs text-mute">{subtitle}</p>}
          </div>
          {headerActions}
          <Tip label={t("common.close")}>
            <DrawerClose aria-label={t("common.close")} className={`${btn.ghostIcon} -me-1.5`}>
              <X aria-hidden />
            </DrawerClose>
          </Tip>
        </header>

        <ScrollArea
          className="flex-1"
          contentClassName="px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-4"
        >
          {children}
        </ScrollArea>
      </DrawerContent>
    </Drawer>
  );
}
