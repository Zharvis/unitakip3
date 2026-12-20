// "Working on it: Ali and Zeynep": the others Working on a Roll call (docs/CONTEXT.md), under it in
// a list (the Roll calls list, a Roll call taker's Home) or in a Roll call's header. Nothing while
// nobody is.
import { Users } from "lucide-react";
import type { I18n } from "@/lib/i18n/core";
import { namesWorkingOn, type WorkingOn } from "../working-on-names";

/**
 * `people`: who is Working on it, in any order (each named once, by name, nameless accounts left
 * out). `label`: "Working on it: …" under a Roll call in a list (the default), "Also working on
 * it: …" on the Roll call's own page.
 */
export function WorkingOnLine({
  people,
  label = "attendance.overview.workingOn",
  i18n: { t, f },
  className = "",
}: {
  people: readonly WorkingOn[];
  label?: "attendance.overview.workingOn" | "attendance.take.workingOn";
  i18n: Pick<I18n, "t" | "f">;
  className?: string;
}) {
  const names = namesWorkingOn(people, f.compare);
  if (names.length === 0) return null;
  return (
    <span className={`flex items-center gap-1 text-xs font-semibold text-pine ${className}`}>
      <Users aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0">{t(label, { names: String(f.list(names)) })}</span>
    </span>
  );
}
