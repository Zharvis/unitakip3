"use client";

import { useEffect, useState } from "react";
import { callAction } from "@/lib/call-action";
import type { TodayRollCall } from "@/modules/attendance/roll-calls";
import { usedTodayRollCalls } from "./actions";

/**
 * Today's Roll calls under each title, read once when a title picker opens (so a page left open
 * since the morning still warns of a Roll call started since): empty until they arrive, and if
 * they can't be read.
 */
export function useUsedToday(): readonly TodayRollCall[] {
  const [used, setUsed] = useState<readonly TodayRollCall[]>([]);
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
