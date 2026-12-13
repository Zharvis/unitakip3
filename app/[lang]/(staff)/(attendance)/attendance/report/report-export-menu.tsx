"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronDown, Download, FileText, Image as ImageIcon, Loader2 } from "lucide-react";
import { Toast, type ToastState } from "@/components/toast";
import { usePageAction } from "@/components/page-actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { useI18n } from "@/lib/i18n/client";
import { formatPercent, type Levels } from "@/modules/attendance/rate";
import type { ReportMatrix, ReportSection } from "@/modules/attendance/report-model";
import {
  buildExportFilename,
  withoutYear,
  type ExportReportInput,
} from "@/modules/attendance/report-export-model";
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
 * Staff Export menu for the Attendance Report Table view (ADR 0013): a menu button with one item
 * per format. Lazily loads the vector PDF renderer (with bundled Unicode fonts) or the Canvas JPEG
 * renderer when its item is chosen.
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
  const toastId = useRef(0);

  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const isDisabled = disabled || busy !== null;

  // On a phone Export is a page action, which asks for the format in a dialog; the menu is for md up.
  const [choosing, setChoosing] = useState(false);
  usePageAction(
    isDisabled
      ? null
      : { key: "export", label: t("attendance.report.export"), icon: <Download />, order: 1, run: () => setChoosing(true) },
  );

  const showError = useCallback((text: string) => {
    toastId.current += 1;
    setToast({ id: toastId.current, tone: "error", text });
  }, []);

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

  return (
    <>
      {/* The export runs after the menu has closed, so the item is not kept pending. */}
      <Menu onAction={(format) => void runExport(format as ExportFormat)}>
        <MenuTrigger
          variant="secondary"
          disabled={isDisabled}
          // Focus comes back here when the menu closes, and must not drop to <body> as the export starts.
          focusableWhenDisabled={busy !== null}
          aria-busy={busy !== null}
          className="group max-md:hidden aria-disabled:cursor-not-allowed aria-disabled:opacity-50 data-open:ring-2 data-open:ring-pine/30"
        >
          {busy !== null ? <Loader2 aria-hidden className="animate-spin" /> : <Download aria-hidden />}
          <span>{busy !== null ? t("attendance.report.exporting") : t("attendance.report.export")}</span>
          <ChevronDown aria-hidden className="!size-3.5 text-mute transition-transform group-data-open:rotate-180" />
        </MenuTrigger>
        <MenuContent>
          <MenuItem value="pdf">
            <FileText aria-hidden />
            <span>{t("attendance.report.exportPdf")}</span>
          </MenuItem>
          <MenuItem value="jpeg">
            <ImageIcon aria-hidden />
            <span>{t("attendance.report.exportJpeg")}</span>
          </MenuItem>
        </MenuContent>
      </Menu>

      {choosing && (
        <Dialog title={t("attendance.report.export")} onClose={() => setChoosing(false)} swipeToClose>
          <div className="flex flex-col gap-2">
            {(
              [
                { format: "pdf", label: "attendance.report.exportPdf", icon: <FileText aria-hidden /> },
                { format: "jpeg", label: "attendance.report.exportJpeg", icon: <ImageIcon aria-hidden /> },
              ] as const
            ).map(({ format, label, icon }) => (
              <Button
                key={format}
                variant="secondary"
                className="justify-start"
                onClick={() => {
                  setChoosing(false);
                  void runExport(format);
                }}
              >
                {icon}
                {t(label)}
              </Button>
            ))}
          </div>
        </Dialog>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
