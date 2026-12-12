"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Save } from "lucide-react";
import type { ActionState } from "@/lib/action";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, popupOpenIn } from "@/components/ui";
import { Button } from "@/components/ui/button";

/**
 * A card that shows its data read-only (`view`) with **Edit** in its header (docs/CONTEXT.md, "UI
 * conventions"). Edit turns the card into its form in place: `children` are the fields, then
 * Cancel and Save. Cancel or Escape drops what was typed; a successful save returns to the read-only view.
 * `extra` (such as a Delete form) shows below the form, only while editing. Without `canEdit` it is
 * a plain read-only card.
 */
export function EditableCard({
  title,
  view,
  action,
  canEdit = true,
  extra,
  className,
  children,
}: {
  title: React.ReactNode;
  view: React.ReactNode;
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  canEdit?: boolean;
  extra?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const formBox = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  // Where focus goes when editing starts or ends; null on the first render, which moves nothing.
  const moved = useRef<boolean | null>(null);

  useEffect(() => {
    if (moved.current === null) {
      moved.current = editing;
      return;
    }
    if (moved.current === editing) return;
    moved.current = editing;
    if (editing) {
      // The first field. A Select, Checkbox or Switch is its button; the native element it submits through is hidden.
      formBox.current
        ?.querySelector<HTMLElement>(
          ":is(input:not([type=hidden]), textarea, select):not([aria-hidden=true]), [role=combobox], [role=checkbox], [role=switch]",
        )
        ?.focus();
    } else {
      editButton.current?.focus();
    }
  }, [editing]);

  return (
    <Card
      title={title}
      className={className}
      actions={
        canEdit &&
        !editing && (
          <Button ref={editButton} variant="secondary" onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
            {t("common.edit")}
          </Button>
        )
      }
    >
      {editing ? (
        // Escape cancels, as in the Settings editors.
        <div
          ref={formBox}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !e.defaultPrevented && !popupOpenIn(e.currentTarget)) {
              e.preventDefault();
              setEditing(false);
            }
          }}
        >
          <ActionForm action={action} onSuccess={() => setEditing(false)} className="flex flex-col gap-3">
            {children}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setEditing(false)}>
                {t("common.cancel")}
              </Button>
              <SubmitButton>
                <Save aria-hidden />
                {t("common.save")}
              </SubmitButton>
            </div>
          </ActionForm>
          {extra}
        </div>
      ) : (
        view
      )}
    </Card>
  );
}
