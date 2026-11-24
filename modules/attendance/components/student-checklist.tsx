"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { foldForSearch } from "@/lib/search";
import { keptSelection } from "../selection";
import { useI18n } from "@/lib/i18n/client";
import { btn, input } from "@/components/ui";

export type ChecklistStudent = { id: number; firstName: string; lastName: string };

/**
 * A searchable checklist of students, A–Z, inside a form: each checked one is submitted as
 * `name` (default `students`). The search only hides rows, so a checked student stays checked
 * while hidden. `defaultChecked` is the starting selection. When `students` changes (a refresh),
 * the ticks stay on the students still listed.
 */
export function StudentChecklist({
  students,
  defaultChecked = [],
  name = "students",
}: {
  students: readonly ChecklistStudent[];
  defaultChecked?: readonly number[];
  name?: string;
}) {
  const { t, f } = useI18n();
  const [ticked, setChecked] = useState(() => new Set(defaultChecked));
  const checked = keptSelection(ticked, students);
  const [query, setQuery] = useState("");
  const sorted = useMemo(
    () =>
      students
        .map((s) => ({ ...s, label: t("common.sortName", { first: s.firstName, last: s.lastName }) }))
        .sort((a, b) => f.compare(a.label, b.label)),
    [students, t, f],
  );
  const q = foldForSearch(query);
  const shown = new Set(sorted.filter((s) => !q || foldForSearch(s.label).includes(q)).map((s) => s.id));
  const toggle = (id: number, on: boolean) =>
    setChecked((prev) => {
      const next = keptSelection(prev, students);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t("attendance.start.search")}</span>
          <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-mute" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("attendance.start.search")}
            className={`${input} w-full ps-9`}
          />
        </label>
        <button
          type="button"
          className={btn.ghost}
          onClick={() => setChecked((prev) => new Set([...keptSelection(prev, students), ...shown]))}
        >
          {t("attendance.start.selectShown")}
        </button>
        <button type="button" className={btn.ghost} onClick={() => setChecked(new Set())} disabled={checked.size === 0}>
          {t("attendance.start.clear")}
        </button>
      </div>
      <p role="status" className="text-xs font-semibold text-mute">
        {t("attendance.start.selected", { count: checked.size })}
      </p>
      <ul className="flex max-h-[50dvh] flex-col overflow-y-auto rounded-[0.75rem] bg-sunken/40 p-1">
        {sorted.map((s) => (
          <li key={s.id} hidden={!shown.has(s.id)}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[0.5rem] px-2 text-sm hover:bg-surface">
              <input
                type="checkbox"
                name={name}
                value={s.id}
                checked={checked.has(s.id)}
                onChange={(e) => toggle(s.id, e.target.checked)}
                className="size-4"
              />
              {s.label}
            </label>
          </li>
        ))}
        {shown.size === 0 && <li className="px-2 py-3 text-sm text-mute">{t("attendance.start.noMatch")}</li>}
      </ul>
    </div>
  );
}
