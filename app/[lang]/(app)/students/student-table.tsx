"use client";

import Link from "next/link";
import { useState } from "react";
import { CircleCheck, CircleOff, UserMinus, UserPlus, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Dot, btn, input } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { bulkUpdateStudents } from "./actions";

export type StudentRow = {
  id: number;
  first_name: string;
  last_name: string;
  is_active: boolean;
  outside_paused: boolean;
  groups: { id: number; name: string; color: string | null }[];
  uniEntries: number;
};

/** The student list with checkboxes; selected students can be added to or removed from a group at once. */
export function StudentTable({
  students,
  groups,
  isAdmin,
}: {
  students: StudentRow[];
  groups: { id: number; name: string }[];
  isAdmin: boolean;
}) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  // Ignore ids of students that are no longer listed (e.g. deleted in another tab).
  const selected = students.filter((s) => picked.has(s.id)).map((s) => s.id);
  const all = selected.length === students.length;

  const toggle = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      {selected.length > 0 && (
        <ActionForm
          action={bulkUpdateStudents}
          className="sticky top-0 z-10 -mx-4 -mt-4 mb-3 flex flex-wrap items-center gap-2 rounded-t-lg border-b border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-800"
        >
          {selected.map((id) => (
            <input key={id} type="hidden" name="student_id" value={id} />
          ))}
          <span className="mr-2 text-sm font-medium">{t("students.selection.count", { count: selected.length })}</span>
          {groups.length > 0 && (
            <>
              <select name="group_id" aria-label={t("students.selection.group")} defaultValue="" className={input}>
                <option value="" disabled>
                  {t("students.selection.pickGroup")}
                </option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <SubmitButton variant="secondary" name="op" value="add_group">
                <UserPlus aria-hidden />
                {t("students.selection.addToGroup")}
              </SubmitButton>
              <SubmitButton variant="secondary" name="op" value="remove_group">
                <UserMinus aria-hidden />
                {t("students.selection.removeFromGroup")}
              </SubmitButton>
            </>
          )}
          {isAdmin && (
            <>
              <SubmitButton variant="ghost" name="op" value="activate">
                <CircleCheck aria-hidden />
                {t("students.selection.activate")}
              </SubmitButton>
              <SubmitButton variant="ghost" name="op" value="deactivate">
                <CircleOff aria-hidden />
                {t("students.selection.deactivate")}
              </SubmitButton>
            </>
          )}
          <button type="button" onClick={() => setPicked(new Set())} className={`${btn.ghost} ml-auto`}>
            <X aria-hidden />
            {t("students.selection.clear")}
          </button>
        </ActionForm>
      )}

      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr>
            <th className="w-8 pb-2">
              <input
                type="checkbox"
                aria-label={t("students.selection.all")}
                checked={all}
                ref={(el) => {
                  if (el) el.indeterminate = selected.length > 0 && !all;
                }}
                onChange={() => setPicked(all ? new Set() : new Set(students.map((s) => s.id)))}
                className="cursor-pointer"
              />
            </th>
            <th className="pb-2 font-medium">{t("students.columns.name")}</th>
            <th className="pb-2 font-medium">{t("students.columns.groups")}</th>
            <th className="pb-2 font-medium">{t("students.columns.uniEntries")}</th>
            <th className="pb-2 font-medium">{t("students.columns.status")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {students.map((s) => {
            const name = t("common.sortName", { first: s.first_name, last: s.last_name });
            const dim = s.is_active ? "" : "opacity-50";
            return (
              <tr key={s.id} className={picked.has(s.id) ? "bg-slate-50 dark:bg-slate-800/50" : ""}>
                <td className="py-2">
                  <input
                    type="checkbox"
                    aria-label={t("students.selection.select", { name })}
                    checked={picked.has(s.id)}
                    onChange={() => toggle(s.id)}
                    className="cursor-pointer"
                  />
                </td>
                <td className={`py-2 ${dim}`}>
                  <Link href={`/students/${s.id}`} className="font-medium hover:underline">
                    {name}
                  </Link>
                </td>
                <td className={`py-2 ${dim}`}>
                  <div className="flex flex-wrap gap-2">
                    {s.groups.map((g) => (
                      <span key={g.id} className="inline-flex items-center gap-1">
                        <Dot color={g.color} />
                        {g.name}
                      </span>
                    ))}
                  </div>
                </td>
                <td className={`py-2 ${dim}`}>{s.uniEntries}</td>
                <td className={`py-2 ${dim}`}>
                  <div className="flex gap-1">
                    {!s.is_active && <Badge>{t("common.inactive")}</Badge>}
                    {s.outside_paused && <Badge tone="amber">{t("students.planPaused")}</Badge>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
