import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { callAction } from "@/lib/call-action";
import type { Message } from "@/lib/i18n/core";
import {
  commitDraftEdit,
  effectiveDraftAssignments,
  noPendingDraftEdits,
  settleDraftEdit,
  type PendingDraftEdits,
} from "@/modules/duties/pending-draft-edits";
import type { DutyAssignment } from "@/modules/duties/plans-model";
import { setDraftStudentDutiesAction } from "../actions";

/**
 * The Draft editor's pending draft edits (Ticket #160): shows each Student's new Duties right away
 * and saves them through the Server Action, inside a transition. The edit is settled right after
 * the Server Action returns, as the Draft editor always did, so the edit gives way to the refreshed
 * draft. A failed save, or one that gets no answer (offline, `callAction`), rolls the Student back
 * and is reported through `onError`.
 */
export function usePendingDraftEdits({
  draftId,
  serverAssignments,
  onError,
}: {
  draftId: number;
  serverAssignments: readonly DutyAssignment[];
  onError: (error: Message) => void;
}) {
  const [edits, setEdits] = useState<PendingDraftEdits>(noPendingDraftEdits);
  // The latest edits, ahead of rendering, so back-to-back commits get distinct sequence numbers.
  const latestRef = useRef<PendingDraftEdits>(noPendingDraftEdits);
  const [, startTransition] = useTransition();

  const update = useCallback((next: PendingDraftEdits) => {
    latestRef.current = next;
    setEdits(next);
  }, []);

  /** Shows and saves a Student's new Duty types; returns false when nothing changed. */
  const commit = useCallback(
    (studentId: number, dutyTypeIds: readonly number[]): boolean => {
      const committed = commitDraftEdit(latestRef.current, serverAssignments, studentId, dutyTypeIds);
      if (!committed) return false;
      update(committed.edits);

      startTransition(async () => {
        const res = await callAction(() => setDraftStudentDutiesAction(draftId, studentId, dutyTypeIds));
        update(settleDraftEdit(latestRef.current, committed.seq));
        if (res?.error) onError(res.error);
      });
      return true;
    },
    [draftId, serverAssignments, onError, update],
  );

  const effectiveAssignments = useMemo(
    () => effectiveDraftAssignments(serverAssignments, edits),
    [serverAssignments, edits],
  );

  return {
    effectiveAssignments,
    commit,
    isSaving: (studentId: number) => edits.byStudent.has(studentId),
    hasPendingEdits: edits.byStudent.size > 0,
  };
}
