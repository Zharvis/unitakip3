"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Download, FileText, Image as ImageIcon, Loader2 } from "lucide-react";
import { Toast, type ToastState } from "@/components/toast";
import { btn } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { formatPercent, type Levels } from "@/modules/attendance/rate";
import type { ReportSection } from "@/modules/attendance/report";
import {
  buildExportFilename,
  withoutYear,
  type ExportReportInput,
} from "@/modules/attendance/report-export-model";
import type { ReportMatrix } from "@/modules/attendance/report-matrix";
import type { Period, ReportSort } from "@/modules/attendance/report-period";

type Props = {
  matrix: ReportMatrix;
  sections: readonly ReportSection[];
  headed: boolean;
  levels: Levels;
  overallAverage: number | null;
  rollCallRates: Readonly<Record<number, number | null>>;
  period: Period;
  sort: ReportSort;
  groupName: string | null;
  titleName: string | null;
  disabled: boolean;
};

type ExportFormat = "pdf" | "jpeg";

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Staff Export dropdown menu for the Attendance Report Table view (ADR 0013):
 * - Uses native `popover="auto"`, `commandfor` / `command="toggle-popover"`, `focusgroup="menu nomemory"`,
 *   and CSS Anchor Positioning, with feature-detected fallbacks for browsers without them.
 * - Lazily loads the vector PDF renderer (with bundled Unicode fonts) or Canvas JPEG renderer on click.
 */
export function ReportExportMenu({
  matrix,
  sections,
  headed,
  levels,
  overallAverage,
  rollCallRates,
  period,
  sort,
  groupName,
  titleName,
  disabled,
}: Props) {
  const { t, f } = useI18n();
  const triggerId = useId();
  const menuId = useId();
  const anchorName = `--export-menu-${triggerId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const enterOnOpen = useRef(false);
  const pointerPressed = useRef(false);
  const toastId = useRef(0);

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const isDisabled = disabled || busy !== null;

  const showError = useCallback((text: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, tone: "error", text });
  }, []);

  const getEnabledItems = useCallback((): HTMLButtonElement[] => {
    const group = groupRef.current;
    if (!group) return [];
    return [...group.querySelectorAll<HTMLButtonElement>("button")].filter((el) => !el.disabled);
  }, []);

  const positionFallback = useCallback(() => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger || !popover) return;
    if (
      typeof CSS !== "undefined" &&
      CSS.supports("position-area", "block-end span-inline-start") &&
      CSS.supports("anchor-name", "--a") &&
      CSS.supports("position-anchor", "--a")
    ) {
      return;
    }

    const rect = trigger.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const isRtl = getComputedStyle(document.documentElement).direction === "rtl";

    let left = isRtl ? rect.left : rect.right - popRect.width;
    left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));

    let top = rect.bottom + gap;
    if (top + popRect.height > window.innerHeight - margin && rect.top - gap - popRect.height >= margin) {
      top = rect.top - gap - popRect.height;
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }, []);

  const closeMenu = useCallback((restoreFocus = false) => {
    const popover = popoverRef.current;
    if (popover && typeof popover.hidePopover === "function") {
      try {
        if (popover.matches(":popover-open")) popover.hidePopover();
      } catch {
        // Ignore if popover API is unavailable or already closed.
      }
    }
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, []);

  // Without Invoker Commands (`commandfor`), fall back to `popovertarget` so clicking an open
  // trigger stays inside the popover's light-dismiss group instead of closing and re-opening.
  useEffect(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    if ("commandForElement" in HTMLButtonElement.prototype) return;
    trigger.setAttribute("popovertarget", menuId);
    trigger.setAttribute("popovertargetaction", "toggle");
    return () => {
      trigger.removeAttribute("popovertarget");
      trigger.removeAttribute("popovertargetaction");
    };
  }, [menuId]);

  // Install focusgroup fallback only when native focusgroup is unsupported.
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    if ("focusGroup" in HTMLElement.prototype) return;

    group.setAttribute("role", "menu");
    group.querySelectorAll("button:not([role])").forEach((item) => {
      item.setAttribute("role", "menuitem");
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const items = getEnabledItems();
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : current < 0
              ? 0
              : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
      event.preventDefault();
      event.stopImmediatePropagation();
      items[next].focus({ preventScroll: true });
    };

    group.addEventListener("keydown", onKeyDown, true);
    return () => group.removeEventListener("keydown", onKeyDown, true);
  }, [getEnabledItems]);

  // Sync aria-expanded, focus entry, fallback positioning, and outside-focus dismissal with popover toggle.
  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;

    const onToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === "open";
      setOpen(nextOpen);

      if (nextOpen) {
        positionFallback();
        if (enterOnOpen.current) {
          enterOnOpen.current = false;
          getEnabledItems()[0]?.focus({ preventScroll: true });
        } else if (pointerPressed.current) {
          pointerPressed.current = false;
          triggerRef.current?.focus({ preventScroll: true });
        }
      } else {
        enterOnOpen.current = false;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      } else if (event.key === "Tab") {
        closeMenu(false);
      }
    };

    popover.addEventListener("toggle", onToggle);
    popover.addEventListener("keydown", onKeyDown);
    return () => {
      popover.removeEventListener("toggle", onToggle);
      popover.removeEventListener("keydown", onKeyDown);
    };
  }, [closeMenu, getEnabledItems, positionFallback]);

  // Close when focus moves outside both the trigger and the menu.
  useEffect(() => {
    if (!open) return;
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      closeMenu(false);
    };
    const onReposition = () => positionFallback();
    document.addEventListener("focusin", onFocusIn);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, closeMenu, positionFallback]);

  const buildInput = useCallback((): ExportReportInput => {
    const sameYear = period.from.slice(0, 4) === period.to.slice(0, 4);
    const filterParts: string[] = [];
    if (groupName) filterParts.push(groupName);
    if (titleName) filterParts.push(titleName);
    if (sort === "rate") {
      filterParts.push(t("attendance.report.exportFilterSort", { sort: t("attendance.report.sortRate") }));
    }

    return {
      matrix,
      sections,
      headed,
      levels,
      overallAverage,
      rollCallRates,
      period,
      filterParts,
      groupName,
      titleName,
      labels: {
        title: t("attendance.report.title"),
        periodRange: `${f.isoDate(period.from)} – ${f.isoDate(period.to)}`,
        rollCallCount: t("attendance.report.rollCallCount", { count: matrix.rollCalls.length }),
        studentCol: t("attendance.report.student"),
        rateCol: t("attendance.report.rateShort"),
        averageRow: t("attendance.report.averageShort"),
        inactiveBadge: t("common.inactive"),
        noGroup: t("students.groups.noGroup"),
        untitled: t("attendance.untitled"),
        exportedAt: t("attendance.report.exportedAt", { time: f.dateTime(new Date()) }),
        pageOf: (page, total) => t("attendance.report.exportPageOf", { page, total }),
        formatDayHeader: (isoDay) => (sameYear ? withoutYear(f.isoDate(isoDay)) : f.isoDate(isoDay)),
        formatPercent: (value) => formatPercent(t, value),
        formatNumber: (value) => f.number(value),
      },
    };
  }, [f, groupName, headed, levels, matrix, overallAverage, period, rollCallRates, sections, sort, t, titleName]);

  const runExport = async (format: ExportFormat) => {
    closeMenu(true);
    if (isDisabled) return;
    setBusy(format);
    try {
      const input = buildInput();
      if (format === "pdf") {
        const { exportReportPdfBlob } = await import("@/modules/attendance/report-export-pdf");
        const blob = await exportReportPdfBlob(input);
        triggerDownload(blob, buildExportFilename({ period, groupName, titleName, ext: "pdf" }));
      } else {
        const { exportReportJpegBlob } = await import("@/modules/attendance/report-export-jpeg");
        const result = await exportReportJpegBlob(input);
        if (!result.ok) {
          showError(
            t(result.reason === "too-large" ? "attendance.report.exportJpegTooLarge" : "attendance.report.exportFailed"),
          );
          return;
        }
        triggerDownload(result.blob, buildExportFilename({ period, groupName, titleName, ext: "jpg" }));
      }
    } catch (err) {
      console.error("[attendance-export]", err);
      showError(t("attendance.report.exportFailed"));
    } finally {
      setBusy(null);
    }
  };

  const handleTriggerPointerDown = () => {
    pointerPressed.current = true;
    enterOnOpen.current = false;
  };

  const handleTriggerClick = () => {
    if (!pointerPressed.current) {
      enterOnOpen.current = true;
    }
  };

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (open) {
        getEnabledItems()[0]?.focus({ preventScroll: true });
      } else {
        enterOnOpen.current = true;
        pointerPressed.current = false;
        triggerRef.current?.click();
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeMenu(true);
    }
  };

  const invokerProps = {
    commandfor: menuId,
    command: "toggle-popover",
  } as Record<string, string>;

  const focusgroupProps = {
    focusgroup: "menu nomemory",
  } as Record<string, string>;

  return (
    <>
      <div className="relative inline-flex">
        <button
          ref={triggerRef}
          id={triggerId}
          type="button"
          disabled={isDisabled}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          aria-busy={busy !== null}
          onPointerDown={handleTriggerPointerDown}
          onClick={handleTriggerClick}
          onKeyDown={handleTriggerKeyDown}
          style={{ anchorName } as React.CSSProperties}
          className={`${btn.secondary} ${open ? "ring-2 ring-pine/30" : ""}`}
          {...invokerProps}
        >
          {busy !== null ? (
            <Loader2 aria-hidden className="animate-spin" />
          ) : (
            <Download aria-hidden />
          )}
          <span>{busy !== null ? t("attendance.report.exporting") : t("attendance.report.export")}</span>
          <ChevronDown aria-hidden className={`size-3.5 text-mute transition-transform ${open ? "rotate-180" : ""}`} />
        </button>

        {/* Immediately after its trigger so browsers add no implicit aria-details. */}
        <div
          ref={popoverRef}
          id={menuId}
          popover="auto"
          style={{ positionAnchor: anchorName } as React.CSSProperties}
          className="min-w-44 rounded-[var(--radius-room)] border border-line bg-surface p-1.5 text-ink shadow-[var(--shadow-lift)]"
        >
          <div ref={groupRef} aria-labelledby={triggerId} className="flex flex-col gap-0.5" {...focusgroupProps}>
            <button
              type="button"
              disabled={isDisabled}
              onPointerMove={(e) => {
                if (e.pointerType === "mouse") e.currentTarget.focus({ preventScroll: true });
              }}
              onClick={() => void runExport("pdf")}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[0.625rem] px-2.5 py-2 text-start text-sm font-semibold text-ink transition-colors hover:bg-sunken focus:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-pine/40 disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-mute"
            >
              <FileText aria-hidden />
              <span>{t("attendance.report.exportPdf")}</span>
            </button>
            <button
              type="button"
              disabled={isDisabled}
              onPointerMove={(e) => {
                if (e.pointerType === "mouse") e.currentTarget.focus({ preventScroll: true });
              }}
              onClick={() => void runExport("jpeg")}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[0.625rem] px-2.5 py-2 text-start text-sm font-semibold text-ink transition-colors hover:bg-sunken focus:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-pine/40 disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-mute"
            >
              <ImageIcon aria-hidden />
              <span>{t("attendance.report.exportJpeg")}</span>
            </button>
          </div>
        </div>
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
