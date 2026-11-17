"use client";

import { useMemo, useState } from "react";
import { ListPlus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, input, label } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { MAX_BULK_STUDENTS, nameKey, parseStudentList } from "@/lib/student-list";
import { createStudents } from "./actions";

/** Paste a list of names to add many students at once. `existing` holds nameKey()s of current students. */
export function BulkAddStudents({ existing }: { existing: string[] }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const have = useMemo(() => new Set(existing), [existing]);
  const parsed = useMemo(() => parseStudentList(text), [text]);
  const rows = parsed.students.map((s) => ({ ...s, exists: have.has(nameKey(s.first_name, s.last_name)) }));
  const fresh = rows.filter((r) => !r.exists).length;
  const tooMany = parsed.students.length > MAX_BULK_STUDENTS;
  const blocked = fresh === 0 || parsed.invalid.length > 0 || tooMany;

  return (
    <ActionForm action={createStudents} onSuccess={() => setText("")} className="flex flex-col gap-3">
      <label className={label}>
        {t("students.bulk.label")}
        <textarea
          name="list"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("students.bulk.placeholder")}
          className={`${input} font-mono`}
        />
      </label>
      <p className="text-xs text-slate-500">{t("students.bulk.hint")}</p>

      {parsed.invalid.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {t("errors.unreadableLines", { lines: parsed.invalid.join(", ") })}
        </p>
      )}
      {tooMany && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {t("errors.tooManyStudents", { max: MAX_BULK_STUDENTS })}
        </p>
      )}

      {rows.length > 0 && (
        <div className="max-h-72 overflow-y-auto rounded-md border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800">
              <tr>
                <th className="px-2 py-1 font-medium">{t("students.bulk.line")}</th>
                <th className="px-2 py-1 font-medium">{t("students.firstName")}</th>
                <th className="px-2 py-1 font-medium">{t("students.lastName")}</th>
                <th className="px-2 py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={r.line} className={r.exists ? "opacity-50" : ""}>
                  <td className="px-2 py-1 text-slate-400 tabular-nums">{r.line}</td>
                  <td className="px-2 py-1">{r.first_name}</td>
                  <td className="px-2 py-1">{r.last_name}</td>
                  <td className="px-2 py-1 text-right">{r.exists && <Badge>{t("students.bulk.exists")}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center gap-3">
        <SubmitButton disabled={blocked}>
          <ListPlus aria-hidden />
          {t("students.bulk.submit", { count: fresh })}
        </SubmitButton>
        {(rows.length > fresh || parsed.repeated.length > 0) && (
          <span className="text-xs text-slate-500">
            {t("students.bulk.willSkip", { count: rows.length - fresh + parsed.repeated.length })}
          </span>
        )}
      </div>
    </ActionForm>
  );
}
