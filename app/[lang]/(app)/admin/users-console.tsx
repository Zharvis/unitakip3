"use client";

import { useEffect, useRef, useState } from "react";
import { Check, CircleCheck, GraduationCap, Pencil, UserX } from "lucide-react";
import type { Database } from "@/lib/database.types";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, btn, input, label } from "@/components/ui";
import { setRole } from "./actions";

type Role = Database["public"]["Enums"]["app_role"];
/** The roles an admin picks between. Waiting for approval is not a role you give; it's what "Remove access" does. */
const CHOICES = ["staff", "admin", "student"] as const satisfies readonly Role[];
type Choice = (typeof CHOICES)[number];

const ROLE_TONE: Record<Role, "slate" | "amber" | "blue"> = { pending: "amber", student: "slate", staff: "slate", admin: "blue" };

export type LinkableStudent = { id: number; name: string };

export type AdminUser = {
  id: string;
  /** Full name, or the email when there is none. */
  name: string;
  /** Shown under the name when it differs from it. */
  email: string | null;
  role: Role;
  studentId: number | null;
  /** The linked Student, for student accounts. */
  student: { name: string; active: boolean } | null;
  /** Formatted sign-up time, for the waiting list. */
  signedUp: string;
};

/**
 * The admin console's two lists. Rows are read-only; "Change role" opens one editor at a time
 * under its row, so a half-edited row can never be mistaken for a saved one.
 */
export function UsersConsole({
  pending,
  users,
  selfId,
  unlinked,
}: {
  pending: AdminUser[];
  users: AdminUser[];
  selfId: string;
  /** Active Students no account is linked to yet. */
  unlinked: LinkableStudent[];
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const toggleId = (id: string) => `role-toggle-${id}`;
  const close = (id: string) => {
    setOpen(null);
    requestAnimationFrame(() => document.getElementById(toggleId(id))?.focus());
  };
  const edit = (id: string) => {
    setSaved(null);
    setOpen((cur) => (cur === id ? null : id));
  };
  // Students this account may be linked to: the free ones plus its current one.
  const options = (u: AdminUser) =>
    u.student && u.studentId !== null ? [{ id: u.studentId, name: u.student.name }, ...unlinked] : unlinked;

  const editor = (u: AdminUser, initial: Choice) => (
    <RoleEditor
      user={u}
      initial={initial}
      students={options(u)}
      canRevoke={u.role !== "pending"}
      onCancel={() => close(u.id)}
      onSaved={() => {
        setSaved(u.id);
        close(u.id);
      }}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <Card title={t("admin.pendingTitle", { count: pending.length })}>
        {pending.length === 0 ? (
          <Empty>{t("admin.noPending")}</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {pending.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <Who user={u} />
                <span className="text-xs text-mute">{t("admin.signedUp", { date: u.signedUp })}</span>
                <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
                  <ActionForm action={setRole}>
                    <input type="hidden" name="id" value={u.id} />
                    <input type="hidden" name="role" value="staff" />
                    <SubmitButton variant="secondary">
                      <Check aria-hidden />
                      {t("admin.approve")}
                    </SubmitButton>
                  </ActionForm>
                  <button
                    type="button"
                    id={toggleId(u.id)}
                    aria-expanded={open === u.id}
                    aria-controls={open === u.id ? `role-editor-${u.id}` : undefined}
                    onClick={() => edit(u.id)}
                    className={btn.ghost}
                  >
                    <GraduationCap aria-hidden />
                    {t("admin.approveStudent")}
                  </button>
                </div>
                {open === u.id && editor(u, "student")}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t("admin.usersTitle")}>
        <ul className="flex flex-col divide-y divide-line text-sm">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <Who user={u} self={u.id === selfId} />
              <span className="flex flex-wrap items-center gap-1.5">
                <Badge tone={ROLE_TONE[u.role]}>{t(`roles.${u.role}`)}</Badge>
                {u.role === "student" && <StudentLink student={u.student} />}
              </span>
              <span className="ms-auto flex items-center gap-2">
                {saved === u.id && (
                  <span role="status" className="flex items-center gap-1 text-xs font-semibold text-ok">
                    <CircleCheck aria-hidden className="size-3.5" />
                    {t("admin.saved")}
                  </span>
                )}
                {u.id === selfId ? (
                  <span className="text-xs text-mute">{t("admin.ownRole")}</span>
                ) : (
                  <button
                    type="button"
                    id={toggleId(u.id)}
                    aria-expanded={open === u.id}
                    aria-controls={open === u.id ? `role-editor-${u.id}` : undefined}
                    aria-label={t("admin.changeRoleFor", { name: u.name })}
                    onClick={() => edit(u.id)}
                    className={`${btn.ghost} ${open === u.id ? "bg-sunken text-ink" : ""}`}
                  >
                    <Pencil aria-hidden />
                    {t("admin.changeRole")}
                  </button>
                )}
              </span>
              {open === u.id && editor(u, u.role === "pending" ? "staff" : u.role)}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Who({ user, self }: { user: AdminUser; self?: boolean }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 flex-col">
      <span className="flex items-center gap-2 font-medium">
        <span className="truncate">{user.name}</span>
        {self && <Badge>{t("admin.you")}</Badge>}
      </span>
      {user.email && <span className="truncate text-xs text-mute">{user.email}</span>}
    </span>
  );
}

function StudentLink({ student }: { student: AdminUser["student"] }) {
  const { t } = useI18n();
  if (!student) return <Badge tone="amber">{t("admin.notLinked")}</Badge>;
  return (
    <span className="flex items-center gap-1.5 text-xs text-mute">
      {t("admin.linkedTo", { name: student.name })}
      {!student.active && <Badge>{t("common.inactive")}</Badge>}
    </span>
  );
}

/** The one open role editor: a choice of role (and Student), Cancel/Save, and Remove access. */
function RoleEditor({
  user,
  initial,
  students,
  canRevoke,
  onCancel,
  onSaved,
}: {
  user: AdminUser;
  /** The choice the editor opens on; differs from the saved role when approving as a student. */
  initial: Choice;
  students: LinkableStudent[];
  canRevoke: boolean;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [role, setRoleChoice] = useState<Choice>(initial);
  const [studentId, setStudentId] = useState(user.studentId !== null ? String(user.studentId) : "");
  const ref = useRef<HTMLDivElement>(null);

  // Move focus into the editor on open, so keyboard users land on the choice they came to make.
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>("input[name=role]:checked")?.focus();
  }, []);

  const changed = role !== user.role || (role === "student" && studentId !== String(user.studentId ?? ""));
  const complete = role !== "student" || studentId !== "";
  const confirm =
    role === "admin" && user.role !== "admin"
      ? t("admin.confirmMakeAdmin", { name: user.name })
      : role !== "admin" && user.role === "admin"
        ? t("admin.confirmRemoveAdmin", { name: user.name })
        : undefined;

  return (
    <div
      ref={ref}
      id={`role-editor-${user.id}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
      className="flex basis-full flex-col gap-3 rounded-[var(--radius-room)] bg-ground p-3"
    >
      <ActionForm action={setRole} confirm={confirm} onSuccess={onSaved} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={user.id} />
        <fieldset className="flex flex-col gap-1">
          <legend className="sr-only">{t("admin.roleFor", { name: user.name })}</legend>
          {CHOICES.map((r) => (
            <label
              key={r}
              className="flex cursor-pointer items-start gap-2.5 rounded-[0.75rem] bg-surface px-3 py-2 shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-lift)] has-checked:bg-pine-soft has-checked:shadow-none has-focus-visible:ring-2 has-focus-visible:ring-pine/40"
            >
              <input
                type="radio"
                name="role"
                value={r}
                checked={role === r}
                onChange={() => setRoleChoice(r)}
                className="mt-0.5 size-4 shrink-0"
              />
              <span className="flex flex-col">
                <span className="font-semibold text-ink">{t(`roles.${r}`)}</span>
                <span className="text-xs text-mute">{t(`admin.roleHint.${r}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {role === "student" &&
          (students.length === 0 ? (
            <p className="text-xs font-semibold text-warn">{t("admin.noLinkable")}</p>
          ) : (
            <label className={`${label} max-w-sm`}>
              {t("admin.linkedStudent")}
              <select
                name="student_id"
                required
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className={input}
              >
                <option value="" disabled>
                  {t("admin.pickStudent")}
                </option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          ))}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className={btn.ghost}>
            {t("common.cancel")}
          </button>
          <SubmitButton disabled={!changed || !complete}>
            <Check aria-hidden />
            {t("common.save")}
          </SubmitButton>
        </div>
      </ActionForm>

      {canRevoke && (
        <ActionForm
          action={setRole}
          confirm={t("admin.confirmRevoke", { name: user.name })}
          onSuccess={onSaved}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3"
        >
          <input type="hidden" name="id" value={user.id} />
          <input type="hidden" name="role" value="pending" />
          <SubmitButton variant="danger">
            <UserX aria-hidden />
            {t("admin.revoke")}
          </SubmitButton>
          <span className="text-xs text-mute">{t("admin.revokeHint")}</span>
        </ActionForm>
      )}
    </div>
  );
}
