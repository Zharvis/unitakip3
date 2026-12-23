"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, GraduationCap, LoaderCircle, Pencil, Search, Ticket, UserMinus, UserX, X } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import type { Message } from "@/lib/i18n/core";
import { foldForSearch } from "@/lib/search";
import { Badge, Empty, popupOpenIn } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, CheckboxGroup } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Radio, RadioGroup } from "@/components/ui/radio";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Toast, type ToastState } from "@/components/toast";
import { removePendingUserFromFacility, setGuestName, setRoles, setRollCallTaker } from "./actions";
import { isFacilityAdminRole, type Role } from "@/lib/access";
import type { RoleChange } from "@/lib/users";
import { Tip } from "@/components/ui/tooltip";

/** The roles a facility admin picks between. Waiting for approval is not a role you give; it's what "Remove access" does. */
const CHOICES = ["staff", "facility_admin", "student"] as const satisfies readonly Role[];
type Choice = (typeof CHOICES)[number] | "guest";

const ROLE_TONE: Record<Role, "slate" | "amber" | "blue"> = {
  pending: "amber",
  student: "slate",
  guest: "slate",
  staff: "slate",
  facility_admin: "blue",
  system_admin: "blue",
};

/** The roles a waiting account is approved as in the editor, because they need more than a tap. */
const APPROVE_AS = {
  student: { Icon: GraduationCap, text: "admin.approveStudent", label: "admin.approveStudentFor" },
  guest: { Icon: Ticket, text: "admin.approveGuest", label: "admin.approveGuestFor" },
} as const;
type ApproveAs = keyof typeof APPROVE_AS;

/** Show the users search once the list is longer than one glance. */
const SEARCH_FROM = 8;

export type LinkableStudent = { id: number; name: string };

/** A Module that supports Guests, with its translated name. */
export type GuestModule = { id: string; name: string };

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
  /** For a waiting account: the free Student it most likely belongs to (lib/users). */
  match: { id: number; name: string } | null;
  /** Holds the Roll call taker grant (ADR 0008); only a Student account linked to an active Student can. */
  rollCallTaker: boolean;
  /** The ids of the Modules a Guest may use; empty for every other role. */
  moduleAccess: string[];
  /** Formatted sign-up time, for the waiting list. */
  signedUp: string;
};

const without = <T,>(set: Set<T>, ids: T[]) => {
  const next = new Set(set);
  for (const id of ids) next.delete(id);
  return next;
};
const toPending = (ids: string[]): RoleChange[] => ids.map((id) => ({ id, role: "pending", studentId: null }));

/** The change that puts `u` back as they are now, a Guest with their exact Modules, for Undo. */
const asBefore = (u: AdminUser): RoleChange =>
  u.role === "guest"
    ? { id: u.id, role: u.role, studentId: null, modules: u.moduleAccess, restore: true }
    : { id: u.id, role: u.role, studentId: u.studentId };

/** The account's own name, or null when it has none and the row shows the email instead. */
const ownName = (u: AdminUser) => (u.email === null ? null : u.name);

/** What a role editor saves; `modules` and `name` only where a Guest's are set or changed. */
type Edit = { role: Role; studentId: number | null; modules?: string[]; name?: string };

/** A Guest's corrected name. */
type Rename = { id: string; name: string };

/** What is sent together: role changes, a corrected name, or both. */
type Batch = { changes: RoleChange[]; rename?: Rename };

const idsOf = ({ changes, rename }: Batch) => [...new Set([...changes, ...(rename ? [rename] : [])].map((c) => c.id))];

type Apply = {
  batch: Batch;
  /** What the toast says once the batch went through. */
  message: string;
  /** The batch that puts things back, for the toast's Undo. */
  undo: Batch;
  /** Waiting rows to take off the list straight away (approvals). */
  hide?: string[];
  /** Id of the element to focus once the changes went through and the list has caught up. */
  focusAfter?: string;
};

/** Sends a corrected name, then the role changes, and reports what went through before any error. */
async function send({ changes, rename }: Batch): Promise<{ done: string[]; renamed: boolean; error?: Message }> {
  if (rename) {
    const { error } = await callAction(() => setGuestName(rename.id, rename.name));
    if (error) return { done: [], renamed: false, error };
  }
  const renamed = rename !== undefined;
  if (changes.length === 0) return { done: [], renamed };
  const res = await callAction(() => setRoles(changes));
  // A call that got no answer (offline) comes back with only an error: nothing was done.
  return { done: res.done ?? [], renamed, error: res.error };
}

/**
 * The admin console: the waiting list (oldest first, with checkboxes for approving a term's worth
 * of sign-ins at once) and everyone with access. Every change shows a toast with Undo instead of
 * asking first; only admin rights and removing access still confirm, because those are the ones
 * that can't be taken lightly.
 */
export function UsersConsole({
  pending,
  users,
  selfId,
  unlinked,
  guestModules,
}: {
  pending: AdminUser[];
  users: AdminUser[];
  selfId: string;
  /** Active Students no account is linked to yet. */
  unlinked: LinkableStudent[];
  /** The Modules that support Guests, in display order; while there are none, Guest is not offered. */
  guestModules: GuestModule[];
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  // The role a waiting account's editor opens on.
  const [approveAs, setApproveAs] = useState<ApproveAs>("student");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Waiting rows already approved here; they leave the list before the server confirms.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<ToastState | null>(null);
  const [query, setQuery] = useState("");
  // The waiting account whose removal from the facility is being asked about.
  const [removing, setRemoving] = useState<AdminUser | null>(null);
  const [, startTransition] = useTransition();
  const toastId = useRef(0);
  const pendingHeading = useRef<HTMLHeadingElement>(null);
  // An element id to focus once the server list has caught up (a row that moves lists arrives later).
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const el = focusNext.current && document.getElementById(focusNext.current);
    if (!el) return;
    focusNext.current = null;
    el.focus();
  }, [pending, users]);
  /** Focus `id` now if it's there, or as soon as the next server list renders it. */
  const focusWhenReady = (id: string) => {
    focusNext.current = id;
    requestAnimationFrame(() => {
      const el = focusNext.current === id && document.getElementById(id);
      if (!el) return;
      focusNext.current = null;
      el.focus();
    });
  };

  // Forget hidden rows once the server list no longer has them (or has them back, after an undo elsewhere).
  const [seen, setSeen] = useState(pending);
  if (seen !== pending) {
    setSeen(pending);
    setHidden((h) => new Set([...h].filter((id) => pending.some((u) => u.id === id))));
  }

  const waiting = pending.filter((u) => !hidden.has(u.id));
  const selected = waiting.filter((u) => picked.has(u.id));
  const matched = selected.filter((u) => u.match);
  const allPicked = waiting.length > 0 && selected.length === waiting.length;

  const q = foldForSearch(query);
  const shown = q
    ? users.filter((u) => [u.name, u.email ?? "", u.student?.name ?? ""].some((s) => foldForSearch(s).includes(q)))
    : users;

  const say = (tone: ToastState["tone"], text: string, onUndo?: () => void) =>
    setToast({ id: ++toastId.current, tone, text, onUndo });

  const toggleId = (id: string) => `role-toggle-${id}`;
  const approveAsId = (id: string, role: ApproveAs) => `${role}-toggle-${id}`;
  const approveId = (id: string) => `approve-${id}`;

  /** Focus the next waiting row's approve button (or the heading), before `ids` leave the list. */
  const focusPast = (ids: string[]) => {
    const rest = waiting.filter((u) => !ids.includes(u.id));
    const at = waiting.findIndex((u) => ids.includes(u.id));
    const next = rest[Math.min(Math.max(at, 0), rest.length - 1)];
    (next ? document.getElementById(approveId(next.id)) : pendingHeading.current)?.focus();
  };

  const undo = (batch: Batch) => {
    const [first] = idsOf(batch);
    startTransition(async () => {
      const res = await send(batch);
      setHidden((h) => without(h, res.done));
      if (res.error) say("error", t.message(res.error));
      else say("ok", t("admin.toast.undone"));
      // Undo was pressed in the toast, which is gone now: land on the row that came back.
      pendingHeading.current?.focus();
      focusWhenReady(batch.changes[0]?.role === "pending" ? approveId(first) : toggleId(first));
    });
  };

  const apply = ({ batch, message, undo: before, hide = [], focusAfter }: Apply) => {
    const ids = idsOf(batch);
    setBusy((b) => new Set([...b, ...ids]));
    // Close the editor now, not when the row reports back: a row whose role changes may move to
    // the other list in the same render that delivers the result, and its editor must not follow it.
    setOpen((cur) => (cur && ids.includes(cur) ? null : cur));
    if (hide.length > 0) {
      focusPast(hide);
      setHidden((h) => new Set([...h, ...hide]));
      // A batch clears the whole selection, so the next bulk button can't catch leftovers by accident.
      setPicked((p) => (hide.length > 1 ? new Set() : without(p, hide)));
    }
    startTransition(async () => {
      const res = await send(batch);
      const { done } = res;
      setBusy((b) => without(b, ids));
      const failed = ids.filter((id) => !done.includes(id));
      if (failed.length > 0) setHidden((h) => without(h, failed));
      // Only what went through can be undone.
      const back: Batch = {
        changes: before.changes.filter((c) => done.includes(c.id)),
        rename: res.renamed ? before.rename : undefined,
      };
      const undoDone = idsOf(back).length > 0 ? () => undo(back) : undefined;
      if (res.error) {
        say("error", t.message(res.error), undoDone);
        return;
      }
      say("ok", message, undoDone);
      if (focusAfter) focusWhenReady(focusAfter);
    });
  };

  const approveStaff = (list: AdminUser[]) =>
    apply({
      batch: { changes: list.map((u) => ({ id: u.id, role: "staff", studentId: null })) },
      message:
        list.length === 1 ? t("admin.toast.approvedStaff", { name: list[0].name }) : t("admin.toast.approvedStaffMany", { count: list.length }),
      undo: { changes: toPending(list.map((u) => u.id)) },
      hide: list.map((u) => u.id),
    });

  const approveMatched = (list: AdminUser[]) =>
    apply({
      batch: { changes: list.map((u) => ({ id: u.id, role: "student", studentId: u.match!.id })) },
      message:
        list.length === 1
          ? t("admin.toast.approvedStudent", { name: list[0].name, student: list[0].match!.name })
          : t("admin.toast.approvedStudentMany", { count: list.length }),
      undo: { changes: toPending(list.map((u) => u.id)) },
      hide: list.map((u) => u.id),
    });

  /** Removes the pending User `u` from this Facility once confirmed (preserving their auth account). */
  const removePending = (u: AdminUser) => {
    setBusy((b) => new Set([...b, u.id]));
    setOpen((cur) => (cur === u.id ? null : cur));
    focusPast([u.id]);
    setHidden((h) => new Set([...h, u.id]));
    setPicked((p) => without(p, [u.id]));
    startTransition(async () => {
      const res = await callAction(() => removePendingUserFromFacility(u.id));
      setBusy((b) => without(b, [u.id]));
      if (res.error) {
        setHidden((h) => without(h, [u.id]));
        say("error", t.message(res.error));
        return;
      }
      say("ok", t("admin.toast.removedFromFacility", { name: u.name }));
    });
  };

  /** What the toast says once `u` has `role`. */
  const roleMessage = (u: AdminUser, role: Role, studentId: number | null) => {
    const { name } = u;
    if (role === "pending") return t("admin.toast.revoked", { name });
    if (u.role === "pending") {
      if (role === "staff") return t("admin.toast.approvedStaff", { name });
      if (role === "guest") return t("admin.toast.approvedGuest", { name });
      if (role === "student") {
        const student = options(u).find((s) => s.id === studentId);
        return t("admin.toast.approvedStudent", { name, student: student?.name ?? "" });
      }
    }
    return t("admin.toast.roleChanged", { name, role: t(`roles.${role}`) });
  };

  /** Saves the role editor of `u`. */
  const save = (u: AdminUser, { role, studentId, modules, name }: Edit) => {
    if (role === "guest" && u.role === "guest") {
      const before = ownName(u);
      apply({
        batch: {
          changes: modules ? [{ id: u.id, role, studentId, modules }] : [],
          rename: name !== undefined ? { id: u.id, name } : undefined,
        },
        message: t("admin.toast.guestSaved", { name: name ?? u.name }),
        undo: {
          changes: modules ? [asBefore(u)] : [],
          // A name can't be emptied again, so a first one has no Undo.
          rename: name !== undefined && before !== null ? { id: u.id, name: before } : undefined,
        },
      });
      requestAnimationFrame(() => document.getElementById(toggleId(u.id))?.focus());
      return;
    }
    apply({
      batch: { changes: [{ id: u.id, role, studentId, ...(modules && { modules }) }] },
      message: roleMessage(u, role, studentId),
      undo: { changes: [asBefore(u)] },
      hide: u.role === "pending" ? [u.id] : [],
      // Someone whose access was removed is back on the waiting list; follow them there.
      focusAfter: role === "pending" ? approveId(u.id) : undefined,
    });
    if (u.role !== "pending") requestAnimationFrame(() => document.getElementById(toggleId(u.id))?.focus());
  };

  /** Grants or withdraws Roll call taker on `u`, with Undo in the toast. */
  const setTaker = (u: AdminUser, on: boolean) => {
    setBusy((b) => new Set([...b, u.id]));
    startTransition(async () => {
      const res = await callAction(() => setRollCallTaker(u.id, on));
      setBusy((b) => without(b, [u.id]));
      if (res.error) {
        say("error", t.message(res.error));
        return;
      }
      say("ok", t(on ? "admin.toast.takerGranted" : "admin.toast.takerWithdrawn", { name: u.name }), () =>
        startTransition(async () => {
          const back = await callAction(() => setRollCallTaker(u.id, !on));
          say(back.error ? "error" : "ok", back.error ? t.message(back.error) : t("admin.toast.undone"));
        }),
      );
    });
  };

  const closeEditor = (u: AdminUser) => {
    setOpen(null);
    requestAnimationFrame(() => document.getElementById(u.role === "pending" ? approveAsId(u.id, approveAs) : toggleId(u.id))?.focus());
  };

  // Students this account may be linked to: the free ones plus its current one.
  const options = (u: AdminUser) =>
    u.student && u.studentId !== null ? [{ id: u.studentId, name: u.student.name }, ...unlinked] : unlinked;

  const editor = (u: AdminUser, initial: Choice) => (
    <RoleEditor
      key={initial}
      user={u}
      initial={initial}
      initialStudent={u.studentId ?? u.match?.id ?? null}
      students={u.match && u.role === "pending" ? sortFirst(options(u), u.match.id) : options(u)}
      guestModules={guestModules}
      busy={busy.has(u.id)}
      onCancel={() => closeEditor(u)}
      onSave={(edit) => save(u, edit)}
    />
  );

  // A third approve button would squeeze the name out beside it, so it needs a wider screen.
  const waitingRow =
    guestModules.length > 0
      ? { row: "lg:grid-cols-[auto_minmax(0,1fr)_auto]", actions: "lg:col-start-3 lg:justify-end" }
      : { row: "sm:grid-cols-[auto_minmax(0,1fr)_auto]", actions: "sm:col-start-3 sm:justify-end" };

  /** The button that opens a waiting account's editor on `role`. */
  const approveAsButton = (u: AdminUser, role: ApproveAs) => {
    const expanded = open === u.id && approveAs === role;
    const { Icon, text, label } = APPROVE_AS[role];
    return (
      <Button
        variant="ghost"
        id={approveAsId(u.id, role)}
        aria-label={t(label, { name: u.name })}
        aria-expanded={expanded}
        aria-controls={expanded ? `role-editor-${u.id}` : undefined}
        onClick={() => {
          setApproveAs(role);
          setOpen(expanded ? null : u.id);
        }}
        className={`max-sm:min-h-10 ${expanded ? "bg-sunken text-ink" : ""}`}
      >
        <Icon aria-hidden />
        <span className="sm:hidden">{t(`roles.${role}`)}…</span>
        <span className="max-sm:hidden">{t(text)}</span>
      </Button>
    );
  };

  return (
    // Capped well below the page width, so a row's actions stay within reach of its name.
    <div className="flex max-w-5xl flex-col gap-4">
      <section aria-labelledby="pending-heading" className="rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)]">
        {selected.length > 0 && (
          <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-3 flex flex-wrap items-center gap-2 rounded-t-[var(--radius-room)] border-b border-line bg-sunken px-4 py-2">
            <span className="me-2 text-sm font-bold">{t("admin.selection.count", { count: selected.length })}</span>
            <Button variant="secondary" onClick={() => approveStaff(selected)}>
              <Check aria-hidden />
              {t("admin.selection.approveStaff")}
            </Button>
            {matched.length > 0 && (
              <Button variant="secondary" onClick={() => approveMatched(matched)}>
                <GraduationCap aria-hidden />
                {t("admin.selection.approveMatched", { count: matched.length })}
              </Button>
            )}
            <Button variant="ghost" onClick={() => setPicked(new Set())} className="ms-auto">
              <X aria-hidden />
              {t("admin.selection.clear")}
            </Button>
          </div>
        )}

        <header className="mb-2 flex items-center gap-3">
          {waiting.length > 1 && (
            <Pick
              label={t("admin.selectAll")}
              checked={allPicked}
              mixed={selected.length > 0 && !allPicked}
              onChange={() => setPicked(allPicked ? new Set() : new Set(waiting.map((u) => u.id)))}
            />
          )}
          <h2 id="pending-heading" ref={pendingHeading} tabIndex={-1} className="flex items-center gap-2 text-base font-bold focus:outline-none">
            {t("admin.pendingTitle")}
            {waiting.length > 0 && <Badge tone="amber">{waiting.length}</Badge>}
          </h2>
        </header>

        {waiting.length === 0 ? (
          <Empty>{t("admin.noPending")}</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {waiting.map((u) => (
              <li
                key={u.id}
                className={`-mx-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-2.5 ${waitingRow.row} ${picked.has(u.id) ? "bg-surface-hover" : ""}`}
              >
                <Pick
                  label={t("admin.select", { name: u.name })}
                  checked={picked.has(u.id)}
                  onChange={() => setPicked((p) => (p.has(u.id) ? without(p, [u.id]) : new Set([...p, u.id])))}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <Who user={u} />
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mute">
                    {t("admin.signedUp", { date: u.signedUp })}
                    {u.match && <Badge tone="blue">{t("admin.match", { name: u.match.name })}</Badge>}
                  </span>
                </span>
                <span className={`col-start-2 flex flex-wrap items-center gap-2 ${waitingRow.actions}`}>
                  <Button
                    variant="secondary"
                    id={approveId(u.id)}
                    disabled={busy.has(u.id)}
                    aria-label={t("admin.approveFor", { name: u.name })}
                    onClick={() => approveStaff([u])}
                    className="max-sm:min-h-10"
                  >
                    {busy.has(u.id) ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <Check aria-hidden />}
                    <span className="sm:hidden">{t("roles.staff")}</span>
                    <span className="max-sm:hidden">{t("admin.approve")}</span>
                  </Button>
                  {approveAsButton(u, "student")}
                  {guestModules.length > 0 && approveAsButton(u, "guest")}
                  <Tip label={t("admin.removeFromFacility")} describe>
                    <Button
                      variant="dangerIcon"
                      disabled={busy.has(u.id)}
                      aria-label={t("admin.removeFromFacilityFor", { name: u.name })}
                      onClick={() => setRemoving(u)}
                      className="max-sm:min-h-10 max-sm:min-w-10"
                    >
                      <UserMinus aria-hidden />
                    </Button>
                  </Tip>
                </span>
                {open === u.id && editor(u, approveAs)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="users-heading" className="rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)]">
        <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 id="users-heading" className="text-base font-bold">
            {t("admin.usersTitle")}
          </h2>
          {users.length > SEARCH_FROM && (
            <span className="relative w-full sm:w-64">
              <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <Input
                type="search"
                aria-label={t("admin.search")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("admin.searchPlaceholder")}
                className="w-full !rounded-full ps-9"
              />
            </span>
          )}
        </header>
        {shown.length === 0 ? (
          <Empty>{t("admin.noResults", { query: query.trim() })}</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {shown.map((u) => (
              <li
                key={u.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-2.5 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)_auto]"
              >
                <Who user={u} self={u.id === selfId} />
                <span className="col-span-full row-start-2 flex flex-wrap items-center gap-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                  <Badge tone={ROLE_TONE[u.role]}>{t(`roles.${u.role}`)}</Badge>
                  {u.role === "student" && <StudentLink user={u} />}
                  {u.role === "student" && u.student?.active && (
                    <TakerSwitch user={u} busy={busy.has(u.id)} onChange={(on) => setTaker(u, on)} />
                  )}
                  {u.role === "student" && u.student && !u.student.active && u.rollCallTaker && (
                    // Stored but not in effect while the Student is inactive.
                    <Badge>{t("admin.rollCallTaker")}</Badge>
                  )}
                  {u.role === "guest" && <GuestAreas user={u} guestModules={guestModules} />}
                </span>
                <span className="col-start-2 row-start-1 flex justify-end sm:col-start-3">
                  {u.id === selfId ? (
                    <span className="max-w-48 text-end text-xs text-mute max-sm:sr-only">{t("admin.ownRole")}</span>
                  ) : (
                    <Button
                      variant="ghost"
                      id={toggleId(u.id)}
                      aria-busy={busy.has(u.id) || undefined}
                      aria-expanded={open === u.id}
                      aria-controls={open === u.id ? `role-editor-${u.id}` : undefined}
                      aria-label={t("admin.changeRoleFor", { name: u.name })}
                      onClick={() => !busy.has(u.id) && setOpen((cur) => (cur === u.id ? null : u.id))}
                      className={open === u.id ? "bg-sunken text-ink" : ""}
                    >
                      {busy.has(u.id) ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <Pencil aria-hidden />}
                      <span className="max-sm:sr-only">{t("admin.changeRole")}</span>
                    </Button>
                  )}
                </span>
                {open === u.id &&
                  editor(
                    u,
                    isFacilityAdminRole(u.role)
                      ? "facility_admin"
                      : u.role === "staff" || u.role === "student" || (u.role === "guest" && guestModules.length > 0)
                        ? u.role
                        : "staff",
                  )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {removing && (
        <ConfirmDialog
          title={t("admin.confirmRemoveFromFacility", { name: removing.name })}
          confirmLabel={t("admin.removeFromFacility")}
          variant="danger"
          onConfirm={() => removePending(removing)}
          onClose={() => setRemoving(null)}
        />
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}

/** Puts the suggested Student at the top of the picker. */
function sortFirst(students: LinkableStudent[], id: number) {
  return [...students.filter((s) => s.id === id), ...students.filter((s) => s.id !== id)];
}

/** A row checkbox with a hit area larger than the box. */
function Pick({ label: text, checked, mixed, onChange }: { label: string; checked: boolean; mixed?: boolean; onChange: () => void }) {
  return (
    <label className="-m-2 flex cursor-pointer p-2">
      <Checkbox aria-label={text} checked={mixed ? "indeterminate" : checked} onCheckedChange={() => onChange()} />
    </label>
  );
}

function Who({ user, self }: { user: AdminUser; self?: boolean }) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 flex-col">
      <span className="flex min-w-0 items-center gap-2 font-medium">
        <span className="truncate">{user.name}</span>
        {self && <Badge>{t("admin.you")}</Badge>}
      </span>
      {user.email && <span className="truncate text-xs text-mute">{user.email}</span>}
    </span>
  );
}

/** The linked Student, named only when it differs from the account's own name. */
function StudentLink({ user }: { user: AdminUser }) {
  const { t } = useI18n();
  const { student } = user;
  if (!student) return <Badge tone="amber">{t("admin.notLinked")}</Badge>;
  const same = foldForSearch(student.name) === foldForSearch(user.name);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-mute">
      <span className="truncate">{same ? t("admin.linked") : t("admin.linkedTo", { name: student.name })}</span>
      {!student.active && <Badge>{t("common.inactive")}</Badge>}
    </span>
  );
}

/** The Modules a Guest may use, or that they have none. */
function GuestAreas({ user, guestModules }: { user: AdminUser; guestModules: GuestModule[] }) {
  const { t, f } = useI18n();
  const names = guestModules.filter((m) => user.moduleAccess.includes(m.id)).map((m) => m.name);
  if (names.length === 0) return <Badge tone="amber">{t("admin.noGuestAreas")}</Badge>;
  return <span className="min-w-0 text-xs text-mute">{f.list(names)}</span>;
}

/** The Roll call taker switch on an active Student account (ADR 0008). */
function TakerSwitch({ user, busy, onChange }: { user: AdminUser; busy: boolean; onChange: (on: boolean) => void }) {
  const { t } = useI18n();
  const on = user.rollCallTaker;
  return (
    <label className="ms-1 inline-flex cursor-pointer items-center gap-1.5 text-xs text-mute has-data-disabled:cursor-not-allowed has-data-disabled:opacity-50">
      <Switch
        aria-label={t("admin.rollCallTakerFor", { name: user.name })}
        checked={on}
        disabled={busy}
        onCheckedChange={(next) => onChange(next)}
      />
      {t("admin.rollCallTaker")}
    </label>
  );
}

/** The one open role editor: a choice of role (and Student, or a Guest's Modules and name), Cancel/Save, and Remove access. */
function RoleEditor({
  user,
  initial,
  initialStudent,
  students,
  guestModules,
  busy,
  onCancel,
  onSave,
}: {
  user: AdminUser;
  /** The choice the editor opens on; differs from the saved role when approving someone. */
  initial: Choice;
  /** The Student preselected: the linked one, or the suggested match. */
  initialStudent: number | null;
  students: LinkableStudent[];
  guestModules: GuestModule[];
  busy: boolean;
  onCancel: () => void;
  onSave: (edit: Edit) => void;
}) {
  const { t } = useI18n();
  const choices: readonly Choice[] = guestModules.length > 0 ? [...CHOICES, "guest"] : CHOICES;
  const [role, setRoleChoice] = useState<Choice>(initial);
  const [studentId, setStudentId] = useState(initialStudent !== null ? String(initialStudent) : "");
  const savedModules = guestModules.map((m) => m.id).filter((id) => user.moduleAccess.includes(id));
  const [modules, setModules] = useState<string[]>(savedModules);
  const savedName = ownName(user) ?? "";
  const [name, setName] = useState(savedName);
  // What a save was refused for, until it is put right.
  const [missing, setMissing] = useState<"modules" | "name" | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  // The question to answer before a save goes through: admin rights, or removing access.
  const [asking, setAsking] = useState<{ title: string; confirmLabel?: string; run: () => void } | null>(null);

  // Move focus into the editor on open, so keyboard users land on the choice they came to make.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }, []);

  const wasGuest = user.role === "guest";
  const modulesChanged = modules.length !== savedModules.length || modules.some((id) => !savedModules.includes(id));
  const nameChanged = name.trim() !== savedName;
  const changed =
    role !== user.role ||
    (role === "student" && studentId !== String(user.studentId ?? "")) ||
    (role === "guest" && (modulesChanged || nameChanged));
  const complete = role !== "student" || studentId !== "";
  const confirm =
    isFacilityAdminRole(role) && !isFacilityAdminRole(user.role)
      ? t("admin.confirmMakeAdmin", { name: user.name })
      : !isFacilityAdminRole(role) && isFacilityAdminRole(user.role)
        ? t("admin.confirmRemoveAdmin", { name: user.name })
        : undefined;

  return (
    <div
      ref={ref}
      id={`role-editor-${user.id}`}
      onKeyDown={(e) => {
        // Not an Escape for the open Student list, nor one from the question asked on top.
        if (e.key !== "Escape" || e.defaultPrevented || popupOpenIn(e.currentTarget) || !e.currentTarget.contains(e.target as Node))
          return;
        e.stopPropagation();
        onCancel();
      }}
      className="col-span-full flex max-w-2xl flex-col gap-3 pt-1 pb-1 sm:col-start-2"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!changed || !complete || busy) return;
          if (role === "guest") {
            // Someone becoming a Guest needs a Module; one who already is can be left with none.
            const lacks = !wasGuest && modules.length === 0 ? "modules" : wasGuest && nameChanged && !name.trim() ? "name" : null;
            setMissing(lacks);
            if (lacks) {
              ref.current?.querySelector<HTMLElement>(lacks === "name" ? "input[type=text]" : "[role=checkbox]")?.focus();
              return;
            }
          }
          const edit: Edit = {
            role,
            studentId: role === "student" ? Number(studentId) : null,
            ...(role === "guest" && (!wasGuest || modulesChanged) && { modules }),
            ...(role === "guest" && wasGuest && nameChanged && { name: name.trim() }),
          };
          const run = () => onSave(edit);
          if (confirm) setAsking({ title: confirm, run });
          else run();
        }}
        className="flex flex-col gap-3"
      >
        <RadioGroup
          aria-label={t("admin.roleFor", { name: user.name })}
          value={role}
          onValueChange={(next) => {
            const choice = choices.find((r) => r === next);
            if (choice) setRoleChoice(choice);
          }}
          className="flex flex-col gap-0.5"
        >
          {choices.map((r) => (
            <label
              key={r}
              className="flex cursor-pointer items-start gap-2.5 rounded-[0.75rem] px-3 py-2 transition-colors hover:bg-surface-hover has-data-checked:bg-sunken has-focus-visible:ring-2 has-focus-visible:ring-pine/40"
            >
              <Radio value={r} className="mt-0.5" />
              <span className="flex flex-col">
                <span className="font-semibold text-ink">{t(`roles.${r}`)}</span>
                <span className="text-xs text-mute">{t(`admin.roleHint.${r}`)}</span>
              </span>
            </label>
          ))}
        </RadioGroup>

        {role === "student" &&
          (students.length === 0 ? (
            <p className="ps-3 text-xs font-semibold text-warn">{t("admin.noLinkable")}</p>
          ) : (
            <Field className="max-w-sm ps-3">
              <FieldLabel>{t("admin.linkedStudent")}</FieldLabel>
              <Select
                required
                items={students.map((s) => ({ value: String(s.id), label: s.name }))}
                placeholder={t("admin.pickStudent")}
                value={studentId || null}
                onValueChange={(next) => setStudentId(next ?? "")}
              >
                <SelectTrigger />
                <SelectContent>
                  {students.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ))}

        {role === "guest" && (
          <div className="flex max-w-sm flex-col gap-3 ps-3">
            {wasGuest && (
              <Field invalid={missing === "name" || undefined}>
                <FieldLabel>{t("common.name")}</FieldLabel>
                <Input
                  type="text"
                  autoComplete="off"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setMissing(null);
                  }}
                />
                {missing === "name" && <FieldError match>{t("errors.nameRequired")}</FieldError>}
              </Field>
            )}
            <Field invalid={missing === "modules" || undefined}>
              <FieldLabel>{t("admin.guestAreas")}</FieldLabel>
              <CheckboxGroup
                value={modules}
                onValueChange={(next) => {
                  setModules([...next]);
                  setMissing(null);
                }}
                className="flex flex-col"
              >
                {guestModules.map((m) => (
                  <label key={m.id} className="flex min-h-10 cursor-pointer items-center gap-2.5 sm:min-h-8">
                    <Checkbox value={m.id} />
                    {m.name}
                  </label>
                ))}
              </CheckboxGroup>
              {missing === "modules" && <FieldError match>{t("errors.pickGuestModule")}</FieldError>}
            </Field>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {user.role !== "pending" && (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                setAsking({
                  title: t("admin.confirmRevoke", { name: user.name }),
                  confirmLabel: t("admin.revoke"),
                  run: () => onSave({ role: "pending", studentId: null }),
                })
              }
              className="me-auto"
            >
              <UserX aria-hidden />
              {t("admin.revoke")}
            </Button>
          )}
          <Button variant="ghost" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={!changed || !complete || busy}>
            {busy ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : <Check aria-hidden />}
            {t("common.save")}
          </Button>
        </div>
      </form>
      {asking && (
        <ConfirmDialog
          title={asking.title}
          confirmLabel={asking.confirmLabel}
          variant={asking.confirmLabel ? "danger" : "primary"}
          onConfirm={asking.run}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}
