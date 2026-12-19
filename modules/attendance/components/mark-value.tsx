"use client";

import { useI18n } from "@/lib/i18n/client";
import { MarkBadge } from "./mark-icon";

/** A mark as a review lists it: its badge and name, or a dash and "Unmarked" for none. */
export function MarkValue({ mark }: { mark: (Parameters<typeof MarkBadge>[0]["mark"] & { name: string }) | null | undefined }) {
  const { t } = useI18n();
  if (mark) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
        <MarkBadge mark={mark} />
        <span>{mark.name}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-mute">
      <span
        aria-hidden
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-sunken text-xs text-faint"
      >
        —
      </span>
      <span>{t("attendance.take.unmarked")}</span>
    </span>
  );
}
