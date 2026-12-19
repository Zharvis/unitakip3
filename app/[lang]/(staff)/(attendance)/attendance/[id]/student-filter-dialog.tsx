"use client";

import { useState, useTransition } from "react";
import type { ActionState } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { StudentChecklist, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import type { Scope } from "@/modules/attendance/roll-calls";
import { scopeStudentIds, updateRollCallStudents } from "../actions";
import { callAction } from "@/lib/call-action";

export type GroupOption = { id: number; name: string; color: string | null; kind: GroupKind };
export type LocationOption = { id: number; name: string };
type ScopeChoice = { kind: "everyone" | "selection" } | { kind: "group" | "club" | "location"; id: number | null };

const SCOPES = ["everyone", "group", "club", "location", "selection"] as const;

const PICK_LABEL = {
  group: "attendance.start.pickGroup",
  club: "attendance.start.pickClub",
  location: "attendance.start.pickLocation",
} as const;

const chip =
  "inline-flex min-h-10 items-center rounded-full bg-surface px-4 text-sm font-semibold text-ink shadow-[var(--shadow-card)] transition-[background-color,color,box-shadow] hover:shadow-[var(--shadow-lift)] data-pressed:bg-pine data-pressed:text-on-pine";

/**
 * Modal dialog behind the Filter icon button: lets staff limit or change which students are in
 * the Roll call by scope (Everyone, Group, Club, Expected at a Location now, or Pick students)
 * and fine-tune via the searchable checklist.
 */
export function StudentFilterDialog({
  rollCallId,
  initialScopeKind,
  initialSelected,
  groups,
  locations,
  byLocation,
  candidates,
  onClose,
  onError,
}: {
  rollCallId: number;
  initialScopeKind: Scope["kind"];
  initialSelected: readonly number[];
  groups: readonly GroupOption[];
  locations: readonly LocationOption[];
  /** Whether the Location scope is offered (staff only). */
  byLocation: boolean;
  candidates: readonly ChecklistStudent[];
  onClose: () => void;
  onError: (res: ActionState) => void;
}) {
  const { t, f } = useI18n();
  const [scope, setScope] = useState<ScopeChoice>(() =>
    initialScopeKind === "group" || initialScopeKind === "club" || initialScopeKind === "location"
      ? { kind: "selection" }
      : { kind: initialScopeKind },
  );
  const [chosen, setChosen] = useState<readonly number[]>(initialSelected);
  const [checklistKey, setChecklistKey] = useState(0);
  const [loadingScope, startLoad] = useTransition();

  const ofKind = (kind: GroupKind) => groups.filter((g) => g.kind === kind).sort((a, b) => f.compare(a.name, b.name));
  const picked = "id" in scope ? scope.id : null;
  const options = scope.kind === "location" ? locations : scope.kind === "group" || scope.kind === "club" ? ofKind(scope.kind) : [];

  const pickItems = [{ value: "", label: t("attendance.start.choose") }, ...options.map((o) => ({ value: String(o.id), label: o.name }))];

  const applyScopeChoice = (next: ScopeChoice) => {
    setScope(next);
    if ("id" in next && next.id === null) {
      setChosen([]);
      setChecklistKey((k) => k + 1);
      return;
    }
    const resolved: Scope = "id" in next ? { kind: next.kind, id: next.id! } : next;
    startLoad(async () => {
      const res = await callAction(() => scopeStudentIds(resolved));
      if (res.error) {
        onError({ error: res.error });
        return;
      }
      setChosen(res.ids ?? []);
      setChecklistKey((k) => k + 1);
    });
  };

  const pickParam = (kind: "group" | "club" | "location") => (kind === "location" ? "location" : "group");

  return (
    <Dialog title={t("attendance.take.filterStudents")} onClose={onClose} swipeToClose>
      <ActionForm action={updateRollCallStudents.bind(null, rollCallId)} onSuccess={onClose} className="flex flex-col gap-3">
        <input type="hidden" name="scope" value={scope.kind} />
        {"id" in scope && picked !== null && <input type="hidden" name={pickParam(scope.kind)} value={picked} />}

        <div role="group" aria-label={t("attendance.start.studentsStep")} className="flex flex-wrap gap-2">
          {SCOPES.filter((kind) => byLocation || kind !== "location").map((kind) => (
            // Pressing the chosen one again applies it again: its students replace what was ticked since.
            <Toggle
              key={kind}
              pressed={scope.kind === kind}
              onPressedChange={() => applyScopeChoice(kind === "everyone" || kind === "selection" ? { kind } : { kind, id: null })}
              className={chip}
            >
              {t(`attendance.start.scope.${kind}`)}
            </Toggle>
          ))}
        </div>

        {"id" in scope && (
          <Field className="max-w-xs">
            <FieldLabel>{t(PICK_LABEL[scope.kind])}</FieldLabel>
            <Select
              items={pickItems}
              value={picked === null ? "" : String(picked)}
              onValueChange={(next) => applyScopeChoice({ kind: scope.kind, id: next ? Number(next) : null })}
            >
              <SelectTrigger />
              <SelectContent>
                {pickItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {scope.kind === "location" && <FieldDescription>{t("attendance.start.locationHint")}</FieldDescription>}
          </Field>
        )}

        <div className={loadingScope ? "opacity-60" : undefined} aria-busy={loadingScope}>
          <StudentChecklist key={checklistKey} students={candidates} groups={ofKind("group")} defaultChecked={chosen} />
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <SubmitButton disabled={loadingScope || ("id" in scope && picked === null)}>{t("attendance.take.applyFilter")}</SubmitButton>
        </div>
      </ActionForm>
    </Dialog>
  );
}
