import { Check, X } from "lucide-react";
import type { MarkKey } from "../lists";
import { isPinnedMark } from "../marking";

type ShownMark = { key: MarkKey | null; code: string };

const SIZES = {
  sm: { icon: "size-3.5", code: "text-[0.6875rem]" },
  md: { icon: "size-5", code: "text-sm" },
  lg: { icon: "size-6", code: "text-base" },
} as const;

/**
 * A mark at a glance (docs/CONTEXT.md, "Roll call mark"): present and absent as ✓ and ✗, every
 * other mark (excused included) as its code. Decorative: what's around it names the mark for
 * screen readers.
 */
export function MarkIcon({ mark, size = "md" }: { mark: ShownMark; size?: keyof typeof SIZES }) {
  if (isPinnedMark(mark)) {
    const Icon = mark.key === "present" ? Check : X;
    return <Icon aria-hidden className={SIZES[size].icon} strokeWidth={2.75} />;
  }
  return (
    <span aria-hidden className={`${SIZES[size].code} inline-flex items-center justify-center leading-none font-extrabold`}>
      {mark.code}
    </span>
  );
}

/** A mark's icon or code in a small circle of its colour, for lists and tables beside its name. */
export function MarkBadge({ mark }: { mark: ShownMark & { color: string } }) {
  return (
    <span
      aria-hidden
      className="mark-pill-on inline-flex size-6 shrink-0 items-center justify-center rounded-full"
      style={{ "--c": mark.color } as React.CSSProperties}
    >
      <MarkIcon mark={mark} size="sm" />
    </span>
  );
}
