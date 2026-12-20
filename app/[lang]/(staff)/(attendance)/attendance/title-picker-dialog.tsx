"use client";

import { useEffect, useState } from "react";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import { TitlePicker, type PickerTitle } from "@/modules/attendance/components/title-picker";
import type { TodayRollCall } from "@/modules/attendance/roll-calls";
import { usedTodayRollCalls } from "./actions";

/**
 * The title picker (modules/attendance/components/title-picker.tsx) with today's Roll calls under
 * each title read as it opens, for its Used today warning: New roll call (./new-roll-call-dialog.tsx)
 * and Copy on a Roll call's page.
 */
export function TitlePickerDialog({
  heading,
  titles,
  onConfirm,
  onClose,
}: {
  heading: string;
  titles: readonly PickerTitle[];
  onConfirm: (titleId: number) => Promise<ActionState>;
  onClose: () => void;
}) {
  const usedToday = useUsedToday();
  return <TitlePicker heading={heading} titles={titles} usedToday={usedToday} onConfirm={onConfirm} onClose={onClose} />;
}

/**
 * Today's Roll calls under each title, read once when a title picker opens (so a page left open
 * since the morning still warns of a Roll call started since): null until they arrive (the picker
 * waits, so the warning can't be skipped), empty if they can't be read (the warning steers and
 * never blocks).
 */
function useUsedToday(): readonly TodayRollCall[] | null {
  const [used, setUsed] = useState<readonly TodayRollCall[] | null>(null);
  useEffect(() => {
    let live = true;
    void callAction(() => usedTodayRollCalls()).then((res) => {
      if (live) setUsed(res?.rollCalls ?? []);
    });
    return () => {
      live = false;
    };
  }, []);
  return used;
}
