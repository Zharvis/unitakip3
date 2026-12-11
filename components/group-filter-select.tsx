"use client";

import { useMemo } from "react";
import { kindSections, type GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";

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
  // Lets the trigger show the chosen name before the list has ever opened.
  const items = useMemo(
    () => [{ value: "", label: t("board.allStudents") }, ...groups.map((g) => ({ value: g.publicId, label: g.name }))],
    [groups, t],
  );
  return (
    <Field>
      <FieldLabel>{t("board.groupFilter")}</FieldLabel>
      <Select items={items} value={value ?? ""} onValueChange={(next) => onChange(next || null)}>
        <SelectTrigger className="max-w-full" />
        <SelectContent>
          <SelectItem value="">{t("board.allStudents")}</SelectItem>
          {sections.map((s) => (
            <SelectGroup key={s.kind}>
              <SelectGroupLabel>{t(s.label)}</SelectGroupLabel>
              {s.items.map((g) => (
                <SelectItem key={g.publicId} value={g.publicId}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
