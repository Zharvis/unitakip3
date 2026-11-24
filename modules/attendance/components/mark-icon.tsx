import { Check, FileCheck, X, type LucideIcon } from "lucide-react";
import type { MarkKey } from "../lists";

/** The icon of each seeded mark. */
const ICONS: Record<MarkKey, LucideIcon> = { present: Check, absent: X, excused: FileCheck };

/**
 * A mark as an icon: the seeded marks have their own, and a mark an admin added shows its first
 * letter. Decorative: the button around it carries the mark's name for screen readers.
 */
export function MarkIcon({ mark, className = "size-5" }: { mark: { key: MarkKey | null; name: string }; className?: string }) {
  const Icon = mark.key ? ICONS[mark.key] : null;
  if (Icon) return <Icon aria-hidden className={className} strokeWidth={2.75} />;
  return (
    <span aria-hidden className={`${className} inline-flex items-center justify-center text-sm leading-none font-extrabold`}>
      {Array.from(mark.name.trim())[0]?.toLocaleUpperCase() ?? "?"}
    </span>
  );
}
