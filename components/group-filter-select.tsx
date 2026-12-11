"use client";

import { useMemo } from "react";
import { kindSections, type GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { input, label } from "@/components/ui";

/**
 * The Group filter as a labelled select, like the board's: "All students", then every Group and
 * every Club by name in two labelled sections; one Group or Club at a time. `onChange` gets the
 * picked `publicId`, or null for everyone; URL-backed pages keep it in `?group=`.
 */
export function GroupFilterSelect({
  value,
  groups,
  onChange,
}: {
  value: string | null;
  groups: readonly { publicId: string; name: string; kind: GroupKind }[];
  onChange: (groupPublicId: string | null) => void;
}) {
  const { t, f } = useI18n();
  const sections = useMemo(
    () => kindSections(groups.toSorted((a, b) => f.compare(a.name, b.name))).filter((s) => s.items.length > 0),
    [groups, f],
  );
  return (
    <label className={label}>
      {t("board.groupFilter")}
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className={`${input} max-w-full`}
      >
        <option value="">{t("board.allStudents")}</option>
        {sections.map((s) => (
          <optgroup key={s.kind} label={t(s.label)}>
            {s.items.map((g) => (
              <option key={g.publicId} value={g.publicId}>
                {g.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
