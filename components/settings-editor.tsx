"use client";

// Settings' Edit-to-change pattern: every row is read-only until an admin presses its Edit button,
// which opens an inline editor (Cancel / Save) in the row. One editor is open per Settings page:
// opening another closes the current one and drops what was typed in it.
import { createContext, use, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { popupOpenIn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";

type Scope = { open: string | null; setOpen: (id: string | null) => void };

const EditorScope = createContext<Scope | null>(null);
/** The id of the editor a form sits in, so it can close it. */
const EditorId = createContext<string | null>(null);

/** Holds which editor is open on a Settings page; wraps the whole page. */
export function SettingsEditorScope({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  return <EditorScope value={{ open, setOpen }}>{children}</EditorScope>;
}

function useScope(): Scope {
  const scope = use(EditorScope);
  if (!scope) throw new Error("Settings editors need a <SettingsEditorScope> above them.");
  return scope;
}

const toggleId = (id: string) => `settings-edit-${id}`;
const panelId = (id: string) => `settings-editor-${id}`;

/** Closes editor `id` and gives focus back to the button that opened it. */
function useClose(id: string | null) {
  const { setOpen } = useScope();
  return () => {
    setOpen(null);
    if (id) requestAnimationFrame(() => document.getElementById(toggleId(id))?.focus());
  };
}

/**
 * One setting or list entry: what it is now (`children`), and for admins (`editor` set) an Edit
 * button that opens `editor` below it. `id` is unique on the page; `editLabel` names the entry for
 * screen readers ("Edit Winter").
 */
export function SettingsRow({
  id,
  children,
  editor,
  editLabel,
}: {
  id: string;
  children: React.ReactNode;
  editor?: React.ReactNode;
  editLabel?: string;
}) {
  const { t } = useI18n();
  const { open } = useScope();
  const isOpen = editor !== undefined && open === id;
  return (
    <div className="py-3">
      <div className="flex items-start gap-3 sm:items-center">
        <div className="min-w-0 flex-1">{children}</div>
        {editor !== undefined && (
          <EditorToggle id={id} label={editLabel} className="shrink-0">
            <Pencil aria-hidden />
            {t("common.edit")}
          </EditorToggle>
        )}
      </div>
      {isOpen && <EditorPanel id={id}>{editor}</EditorPanel>}
    </div>
  );
}

/** The last row of a list, for admins: an Add button that opens a blank editor. */
export function AddRow({ id, label, editor }: { id: string; label: string; editor: React.ReactNode }) {
  const { open } = useScope();
  return (
    <div className="py-3">
      <EditorToggle id={id}>
        <Plus aria-hidden />
        {label}
      </EditorToggle>
      {open === id && <EditorPanel id={id}>{editor}</EditorPanel>}
    </div>
  );
}

/** The button that opens editor `id`, or closes it again while it is open. */
function EditorToggle({
  id,
  label,
  className = "",
  children,
}: {
  id: string;
  /** The accessible name, when the visible text doesn't name the entry. */
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { open, setOpen } = useScope();
  const isOpen = open === id;
  return (
    <Button
      id={toggleId(id)}
      aria-expanded={isOpen}
      aria-controls={isOpen ? panelId(id) : undefined}
      aria-label={label}
      onClick={() => setOpen(isOpen ? null : id)}
      variant="ghost"
      className={`aria-expanded:bg-sunken aria-expanded:text-ink ${className}`}
    >
      {children}
    </Button>
  );
}

/** The open editor: takes focus on open, and Escape cancels it. */
function EditorPanel({ id, children }: { id: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useClose(id);
  // Land keyboard users on the first field they came to change.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea, button")?.focus();
  }, []);
  return (
    <EditorId value={id}>
      <div
        ref={ref}
        id={panelId(id)}
        onKeyDown={(e) => {
          // Not from a dialog opened inside the editor: React bubbles its keys through the portal.
          // Nor one for a select, menu or popover open inside it.
          if (e.key === "Escape" && !e.defaultPrevented && !popupOpenIn(e.currentTarget) && ref.current?.contains(e.target as Node)) {
            e.stopPropagation();
            close();
          }
        }}
        className="mt-3 flex flex-col gap-3 rounded-[var(--radius-card)] bg-sunken p-3"
      >
        {children}
      </div>
    </EditorId>
  );
}

type Action = Parameters<typeof ActionForm>[0]["action"];

/**
 * The editor's main form: its fields, then Cancel and Save. A successful save closes the editor.
 */
export function EditorForm({
  action,
  children,
  saveLabel,
  confirm,
}: {
  action: Action;
  children: React.ReactNode;
  /** Defaults to "Save". */
  saveLabel?: string;
  confirm?: string;
}) {
  const { t } = useI18n();
  const close = useClose(use(EditorId));
  return (
    <ActionForm action={action} confirm={confirm} onSuccess={close} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">{children}</div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button onClick={close} variant="ghost">
          {t("common.cancel")}
        </Button>
        <SubmitButton>{saveLabel ?? t("common.save")}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/** The editor's rarer actions (reorder, retire, delete, clear), below its form. */
export function EditorActions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">{children}</div>;
}

/**
 * One of the editor's rarer actions, as its own form. It closes the editor when it succeeds,
 * unless `stayOpen` (moving an entry up or down, which can take several presses).
 */
export function EditorAction({
  action,
  children,
  confirm,
  stayOpen,
  className,
}: {
  action: Action;
  children: React.ReactNode;
  confirm?: string;
  stayOpen?: boolean;
  className?: string;
}) {
  const close = useClose(use(EditorId));
  return (
    <ActionForm action={action} confirm={confirm} onSuccess={stayOpen ? undefined : close} className={className}>
      {children}
    </ActionForm>
  );
}

/** An entry editor's Move up / Move down; the editor stays open, since reordering can take several presses. */
export function EditorMoveAction({
  action,
  id,
  first,
  last,
}: {
  action: Action;
  id: number;
  first: boolean;
  last: boolean;
}) {
  const { t } = useI18n();
  return (
    <EditorAction action={action} stayOpen className="flex flex-wrap gap-2">
      <input type="hidden" name="id" value={id} />
      <SubmitButton name="direction" value="up" variant="ghost" disabled={first}>
        <ArrowUp aria-hidden />
        {t("settings.moveUp")}
      </SubmitButton>
      <SubmitButton name="direction" value="down" variant="ghost" disabled={last}>
        <ArrowDown aria-hidden />
        {t("settings.moveDown")}
      </SubmitButton>
    </EditorAction>
  );
}

/** An entry editor's Delete, at the end of its actions, after `confirm`. */
export function EditorDeleteAction({
  action,
  id,
  confirm,
  label,
}: {
  action: Action;
  id: number;
  confirm: string;
  label: string;
}) {
  return (
    <EditorAction action={action} confirm={confirm} className="ms-auto">
      <input type="hidden" name="id" value={id} />
      <SubmitButton variant="danger">
        <Trash2 aria-hidden />
        {label}
      </SubmitButton>
    </EditorAction>
  );
}
