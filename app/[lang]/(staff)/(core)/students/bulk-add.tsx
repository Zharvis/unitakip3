"use client";

import { useMemo, useState } from "react";
import { ListPlus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DialogActions, useCloseDialog } from "@/components/dialog-button";
import { Badge } from "@/components/ui";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/client";
import { MAX_BULK_STUDENTS, nameKey, parseStudentList } from "@/lib/student-list";
import { createStudents } from "./actions";
import { ScrollArea } from "@/components/ui/scroll-area";

/**
 * Paste a list of names to add many students at once, in the Add several dialog (a DialogButton).
 * `existing` holds nameKey()s of current students.
 */
export function BulkAddStudents({ existing }: { existing: string[] }) {
  const { t } = useI18n();
  const close = useCloseDialog();
  const [text, setText] = useState("");
  const have = useMemo(() => new Set(existing), [existing]);
  const parsed = useMemo(() => parseStudentList(text), [text]);
  const rows = parsed.students.map((s) => ({ ...s, exists: have.has(nameKey(s.first_name, s.last_name)) }));
  const fresh = rows.filter((r) => !r.exists).length;
  const tooMany = parsed.students.length > MAX_BULK_STUDENTS;
  const blocked = fresh === 0 || parsed.invalid.length > 0 || tooMany;

  return (
    <ActionForm action={createStudents} onSuccess={(s) => close(s.notice)} className="flex flex-col gap-3">
      <Field className="gap-3">
        <span className="flex flex-col gap-1">
          <FieldLabel>{t("students.bulk.label")}</FieldLabel>
          <Textarea
            name="list"
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("students.bulk.placeholder")}
            data-autofocus
          />
        </span>
        <FieldDescription>{t("students.bulk.hint")}</FieldDescription>
      </Field>

      {parsed.invalid.length > 0 && (
        <p className="text-sm text-warn">
          {t("errors.unreadableLines", { lines: parsed.invalid.join(", ") })}
        </p>
      )}
      {tooMany && (
        <p className="text-sm text-warn">
          {t("errors.tooManyStudents", { max: MAX_BULK_STUDENTS })}
        </p>
      )}

      {rows.length > 0 && (
        // Focusable and named, so the scroller is reachable by keyboard (Safari does not make
          // scrollers focusable on its own) and announced as what it is.
          <ScrollArea
            axis="both"
            role="region"
            tabIndex={0}
            aria-label={t("students.bulk.preview")}
            className="overflow-hidden rounded-[0.75rem] border border-line has-focus-visible:ring-2 has-focus-visible:ring-pine/30"
            viewportClassName="max-h-72 focus-visible:outline-none"
          >
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-sunken text-start text-xs text-mute">
              <tr>
                <th scope="col" className="px-2 py-1 font-medium">{t("students.bulk.line")}</th>
                <th scope="col" className="px-2 py-1 font-medium">{t("students.firstName")}</th>
                <th scope="col" className="px-2 py-1 font-medium">{t("students.lastName")}</th>
                <th scope="col" className="px-2 py-1">
                  <span className="sr-only">{t("students.bulk.status")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.line} className={r.exists ? "opacity-50" : ""}>
                  <td className="px-2 py-1 text-faint tabular-nums">{r.line}</td>
                  <td className="px-2 py-1">{r.first_name}</td>
                  <td className="px-2 py-1">{r.last_name}</td>
                  <td className="px-2 py-1 text-right">{r.exists && <Badge>{t("students.bulk.exists")}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      )}

      {(rows.length > fresh || parsed.repeated.length > 0) && (
        <p className="text-xs text-mute">
          {t("students.bulk.willSkip", { count: rows.length - fresh + parsed.repeated.length })}
        </p>
      )}
      <DialogActions onCancel={() => close()}>
        <SubmitButton disabled={blocked}>
          <ListPlus aria-hidden />
          {t("students.bulk.submit", { count: fresh })}
        </SubmitButton>
      </DialogActions>
    </ActionForm>
  );
}
