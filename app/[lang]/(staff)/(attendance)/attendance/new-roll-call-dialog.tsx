"use client";

import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { TitlePicker, type PickerTitle } from "@/modules/attendance/components/title-picker";
import { createRollCall } from "./actions";
import { useUsedToday } from "./use-used-today";

/**
 * New roll call's title picker: confirming starts a Roll call for every active Student under the
 * picked title and opens it; Cancel (`onClose`) starts nothing. It warns of titles Used today, read
 * as it opens. Shared by the Roll calls page's button and floating button, `/attendance/new` (Home)
 * and a Roll call taker's My attendance.
 */
export function NewRollCallDialog({ titles, onClose }: { titles: readonly PickerTitle[]; onClose: () => void }) {
  const { t } = useI18n();
  const usedToday = useUsedToday();
  return (
    <TitlePicker
      heading={t("attendance.start.title")}
      titles={titles}
      usedToday={usedToday}
      onConfirm={(titleId) => callAction(() => createRollCall(titleId))}
      onClose={onClose}
    />
  );
}
