"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ToastState } from "@/components/toast";
import { useI18n } from "@/lib/i18n/client";
import { guardUnsavedLeave } from "@/modules/attendance/leave-guard";
import {
  cellKeyIntent,
  globalKeyIntent,
  guardsLeave,
  initialSession,
  isEditing,
  reportEditSession,
  type BatchEditPayloadItem,
  type MatrixCellCoord,
  type MatrixKeyEventInput,
  type MatrixKeyIntent,
  type ReportEditEvent,
  type ReportEditState,
} from "@/modules/attendance/report-matrix-edit";
import type { ReportMatrix, ReportSection } from "@/modules/attendance/report-model";
import type { SaveReportMatrixEditsResult } from "./actions";

/** What a key on a matrix cell did: whether the cell claimed it, and where the selection is now. */
export type MatrixKeyOutcome = { intent: MatrixKeyIntent; selectedCell: MatrixCellCoord | null };

const DIALOG = '[role="dialog"], [role="alertdialog"]';
// A closed dialog is not in the page, except for the moment it animates out.
const dialogOpen = () => document.querySelector(`:is(${DIALOG}):not([data-closed])`) !== null;

/**
 * The Report's edit session in React: the pure session (report-matrix-edit.ts) plus its side effects
 * (the save action, navigating, refreshing, the toast, the leave guard and the page-wide shortcut
 * keys), whose outcomes go back in as events. DOM checks (an open dialog, typing in an input,
 * composition) live here, not in the session.
 */
export function useReportEditSession(
  matrix: ReportMatrix,
  sections: readonly ReportSection[],
  {
    filterKey,
    save,
  }: {
    filterKey: string;
    save: (edits: BatchEditPayloadItem[]) => Promise<SaveReportMatrixEditsResult>;
  },
) {
  const { t } = useI18n();
  const router = useRouter();
  const [session, setSession] = useState(() => initialSession(matrix, sections, filterKey));
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);

  // The latest session, ahead of rendering: each event is reduced once, against the session as it
  // is, and its result is what the handlers below answer from.
  const latest = useRef<ReportEditState>(session);
  useLayoutEffect(() => {
    latest.current = session;
  }, [session]);

  const send = useCallback((event: ReportEditEvent): ReportEditState => {
    const next = reportEditSession(latest.current, event);
    latest.current = next;
    setSession(next);
    return next;
  }, []);

  const [loaded, setLoaded] = useState({ matrix, sections, filterKey });
  if (loaded.matrix !== matrix || loaded.sections !== sections || loaded.filterKey !== filterKey) {
    setLoaded({ matrix, sections, filterKey });
    setSession((s) => reportEditSession(s, { type: "loaded", matrix, sections, filterKey }));
  }

  // A confirmed "navigate" discard drops the pending edits, so the guard is off before router.push.
  const guarding = guardsLeave(session);
  useEffect(() => {
    if (!guarding) return;
    return guardUnsavedLeave(window, document, (href) => send({ type: "navigate", href }));
  }, [guarding, send]);

  const editing = session.phase.kind === "editing";
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || dialogOpen()) return;
      const target = e.target;
      if (target instanceof HTMLElement && target.closest(DIALOG)) return;

      const input = {
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        isComposing: e.isComposing,
      };
      const intent = globalKeyIntent(input);
      if (!intent) return;
      if (
        intent !== "cancel" &&
        target instanceof HTMLElement &&
        (target.isContentEditable || target.matches("input, textarea, select"))
      ) {
        return;
      }
      e.preventDefault();
      send({ type: "globalKey", input });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing, send]);

  /** Before a filter change: true when it may go ahead (nothing pending), false when the user is asked first. */
  const beforeNavigate = (href: string): boolean => !isEditing(send({ type: "navigate", href }));

  const confirmDiscard = () => {
    const { phase } = latest.current;
    const intent = phase.kind === "discarding" ? phase.intent : null;
    send({ type: "confirmDiscard" });
    if (intent?.kind === "navigate") router.push(intent.href);
  };

  const confirmSave = async () => {
    const next = send({ type: "save" });
    if (next.phase.kind !== "saving") return;
    try {
      const res = await save([...next.phase.edits]);
      if (res.ok) {
        send({ type: "saveSucceeded" });
        toastIdRef.current += 1;
        setToast({ id: toastIdRef.current, tone: "ok", text: t("attendance.report.savedToast", { count: res.updatedCount }) });
      } else if ("conflicts" in res) {
        send({ type: "saveConflicted", conflicts: res.conflicts });
      } else {
        send({ type: "saveFailed", error: t.message(res.error) });
      }
    } catch {
      send({ type: "saveFailed", error: t("errors.generic") });
    }
  };

  const reload = () => {
    send({ type: "reload" });
    router.refresh();
  };

  const cellKey = (input: MatrixKeyEventInput): MatrixKeyOutcome => {
    const intent = cellKeyIntent(latest.current, input);
    if (intent.type === "cancel" && dialogOpen()) return { intent, selectedCell: latest.current.selectedCell };
    return { intent, selectedCell: send({ type: "cellKey", input }).selectedCell };
  };

  return {
    session,
    enter: () => send({ type: "enter" }),
    exit: () => send({ type: "exit" }),
    beforeNavigate,
    keepEditing: () => send({ type: "keepEditing" }),
    confirmDiscard,
    openConfirm: () => send({ type: "openConfirm" }),
    closeConfirm: () => send({ type: "closeConfirm" }),
    confirmSave,
    reload,
    cellKey,
    selectCell: (coord: MatrixCellCoord) => send({ type: "selectCell", coord }),
    applyMark: (markId: number | null) => send({ type: "applyMark", markId }),
    toast,
    dismissToast: () => setToast(null),
  };
}
