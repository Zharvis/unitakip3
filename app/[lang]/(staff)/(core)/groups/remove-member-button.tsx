"use client";

import { startTransition, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { useToast } from "@/components/toast-host";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tooltip";
import { removeMember, restoreMember } from "./actions";

/**
 * Removes one member from a Group or Club at once, with no question: the toast that follows (in
 * the ToastHost around the member list) offers Undo, which gives the membership back.
 */
export function RemoveMemberButton({
  groupId,
  groupName,
  studentId,
  name,
  className,
}: {
  groupId: number;
  groupName: string;
  studentId: number;
  /** The member's full name, for the toast. */
  name: string;
  className?: string;
}) {
  const { t } = useI18n();
  const say = useToast();
  const [removing, startRemoving] = useTransition();
  const remove = () =>
    startRemoving(async () => {
      const res = await callAction(() => removeMember(groupId, studentId));
      if (res?.error) return say("error", t.message(res.error));
      // The member's card is gone by the time Undo is pressed: the toast's host and React's own transition outlive it.
      say("ok", t("groups.memberRemoved", { name, group: groupName }), () =>
        startTransition(async () => {
          const back = await callAction(() => restoreMember(groupId, studentId));
          if (back?.error) say("error", t.message(back.error));
          else say("ok", t("admin.toast.undone"));
        }),
      );
    });
  return (
    <Tip label={t("groups.removeMember")}>
      <Button variant="dangerIcon" className={className} onClick={remove} disabled={removing} aria-label={t("groups.removeMember")}>
        <Trash2 aria-hidden />
      </Button>
    </Tip>
  );
}
