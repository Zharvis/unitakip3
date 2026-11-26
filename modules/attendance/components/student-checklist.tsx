"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { groupSections } from "@/lib/group-sections";
import { foldForSearch } from "@/lib/search";
import { keptSelection } from "../selection";
import { useI18n } from "@/lib/i18n/client";
import { Dot, btn, input } from "@/components/ui";

export type ChecklistStudent = { id: number; firstName: string; lastName: string; groupId: number | null };
export type ChecklistGroup = { id: number; name: string; color: string | null };

/**
 * A searchable checklist of students, under a heading per Group (Groups A–Z, then "No group",
 * each section's students A–Z), inside a form: each checked one is submitted as `name` (default
 * `students`). The search only hides rows (and sections with no match), so a checked student stays
 * checked while hidden. `defaultChecked` is the starting selection. When `students` changes (a
 * refresh), the ticks stay on the students still listed.
 */
export function StudentChecklist({
  students,
  groups,
  defaultChecked = [],
  name = "students",
}: {
  students: readonly ChecklistStudent[];
  groups: readonly ChecklistGroup[];
  defaultChecked?: readonly number[];
  name?: string;
}) {
  const { t, f } = useI18n();
  const [ticked, setChecked] = useState(() => new Set(defaultChecked));
  const checked = keptSelection(ticked, students);
  const [query, setQuery] = useState("");
  const sections = useMemo(
    () =>
      groupSections(
        students.map((s) => ({ ...s, name: t("common.sortName", { first: s.firstName, last: s.lastName }) })),
        groups,
        f.compare,
      ),
    [students, groups, t, f],
  );
  const headed = sections.some((s) => s.group);
  const q = foldForSearch(query);
  const shown = new Set(
    sections.flatMap((sec) => sec.students.filter((s) => !q || foldForSearch(s.name).includes(q)).map((s) => s.id)),
  );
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
      <div className="flex max-h-[50dvh] flex-col gap-2 overflow-y-auto rounded-[0.75rem] bg-sunken/40 p-1">
        {sections.map(({ group, students: sectionStudents }) => {
          const visible = sectionStudents.filter((s) => shown.has(s.id)).length;
          const heading = group?.name ?? t("students.groups.noGroup");
          return (
            <section key={group?.id ?? "none"} hidden={visible === 0} aria-label={headed ? heading : undefined}>
              {headed && (
                <h3 className="flex items-center gap-1.5 px-2 pt-1.5 pb-1 text-xs font-bold text-mute">
                  {group && <Dot color={group.color} />}
                  <span className="truncate">{heading}</span>
                  <span className="text-faint">{f.number(visible)}</span>
                </h3>
              )}
              <ul className="flex flex-col">
                {sectionStudents.map((s) => (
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
                      {s.name}
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {shown.size === 0 && <p className="px-2 py-3 text-sm text-mute">{t("attendance.start.noMatch")}</p>}
      </div>
    </div>
  );
}
