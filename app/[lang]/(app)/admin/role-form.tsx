"use client";

import { useState } from "react";
import { Save } from "lucide-react";
import type { Database } from "@/lib/database.types";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { input } from "@/components/ui";
import { setRole } from "./actions";

type Role = Database["public"]["Enums"]["app_role"];

export type LinkableStudent = { id: number; name: string };

/**
 * A User's role, and for the `student` role the Student the account is linked to. `students`
 * are the Students this user may be linked to: the unlinked active ones plus their current one.
 */
export function RoleForm({
  userId,
  role,
  studentId,
  roles,
  students,
  disabled,
}: {
  userId: string;
  role: Role;
  studentId: number | null;
  roles: readonly Role[];
  students: LinkableStudent[];
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(role);

  return (
    <ActionForm action={setRole} className="ms-auto flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="id" value={userId} />
      <select
        name="role"
        value={selected}
        onChange={(e) => setSelected(e.target.value as Role)}
        aria-label={t("admin.role")}
        disabled={disabled}
        className={input}
      >
        {roles.map((r) => (
          <option key={r} value={r}>
            {t(`roles.${r}`)}
          </option>
        ))}
      </select>
      {selected === "student" && (
        <select name="student_id" defaultValue={studentId ?? ""} aria-label={t("admin.linkedStudent")} className={input}>
          <option value="">{t("admin.noStudent")}</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {!disabled && (
        <SubmitButton variant="secondary">
          <Save aria-hidden />
          {t("common.save")}
        </SubmitButton>
      )}
    </ActionForm>
  );
}
