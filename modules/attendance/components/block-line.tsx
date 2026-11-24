"use client";

import { useI18n } from "@/lib/i18n/client";
import { Dot } from "@/components/ui";
import type { BlockSnapshot } from "@/modules/attendance/roll-calls";

/** A Block snapshot as one line of text: its label, the entry's title, and its Location's name if the label doesn't give it. */
function blockText(block: BlockSnapshot) {
  const location = block.location && block.location.name !== block.label ? block.location.name : null;
  return [block.label, block.detail, location].filter(Boolean).join(" · ");
}

/**
 * Where the board expected the student when they were added to a Roll call, with its Location's
 * dot. Shown only: it never sets or suggests a mark.
 */
export function BlockLine({ block, prefixed = false }: { block: BlockSnapshot; prefixed?: boolean }) {
  const { t } = useI18n();
  const text = blockText(block);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-mute">
      <Dot color={block.location?.color} />
      <span className="truncate">{prefixed ? t("attendance.take.expected", { label: text }) : text}</span>
    </span>
  );
}
