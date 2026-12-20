// "Working on it: Ali and Zeynep" under a Roll call in a list (the Roll calls list, a Roll call
// taker's Home): the others Working on it (docs/CONTEXT.md). Nothing while nobody is.
import { Users } from "lucide-react";
import type { I18n } from "@/lib/i18n/core";

/** `names` in the order to show them (`namesWorkingOn`). */
export function WorkingOnLine({ names, i18n: { t, f }, className = "" }: { names: readonly string[]; i18n: Pick<I18n, "t" | "f">; className?: string }) {
  if (names.length === 0) return null;
  return (
    <span className={`flex items-center gap-1 text-xs font-semibold text-pine ${className}`}>
      <Users aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0">{t("attendance.overview.workingOn", { names: String(f.list(names)) })}</span>
    </span>
  );
}
