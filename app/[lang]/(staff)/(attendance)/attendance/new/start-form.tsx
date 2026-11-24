"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play } from "lucide-react";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, input, label } from "@/components/ui";
import { StudentChecklist, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { startRollCall } from "../actions";

/** The scope the URL chose; a Group or Club scope may not have picked one yet. */
export type ScopeChoice = { kind: "everyone" | "selection" } | { kind: "group" | "club"; id: number | null };

const SCOPES = ["everyone", "group", "club", "selection"] as const;

function startHref(scope: ScopeChoice) {
  const p = new URLSearchParams({ scope: scope.kind });
  if ((scope.kind === "group" || scope.kind === "club") && scope.id !== null) p.set("group", String(scope.id));
  return `/attendance/new?${p}`;
}

const chip =
  "inline-flex min-h-10 cursor-pointer items-center rounded-full px-4 text-sm font-semibold shadow-[var(--shadow-card)] transition-[background-color,color,box-shadow] hover:shadow-[var(--shadow-lift)]";
const chipOn = "bg-pine text-on-pine";
const chipOff = "bg-surface text-ink";

/**
 * The start step: pick a title chip (no free text), choose how the students are chosen (the
 * page refills the checklist from the URL), adjust the checklist, and start.
 */
export function StartForm({
  titles,
  groups,
  scope,
  candidates,
  chosen,
}: {
  titles: readonly { id: number; name: string }[];
  groups: readonly { id: number; name: string; kind: GroupKind }[];
  scope: ScopeChoice;
  candidates: readonly ChecklistStudent[];
  chosen: readonly number[];
}) {
  const { t, f } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  // Kept here, so it survives the scope changing (a navigation to this same page).
  const [title, setTitle] = useState<number | null>(titles.length === 1 ? titles[0].id : null);
  const go = (next: ScopeChoice) => start(() => router.push(startHref(next)));
  const picked = scope.kind === "group" || scope.kind === "club" ? scope.id : null;
  const ofKind = (kind: GroupKind) => groups.filter((g) => g.kind === kind).sort((a, b) => f.compare(a.name, b.name));

  return (
    <ActionForm action={startRollCall} className="flex flex-col gap-4">
      <input type="hidden" name="scope" value={scope.kind} />
      {picked !== null && <input type="hidden" name="group" value={picked} />}

      <Card title={t("attendance.start.titleStep")}>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{t("attendance.start.titleStep")}</legend>
          {titles.map((tt) => (
            <label key={tt.id} className={`${chip} ${title === tt.id ? chipOn : chipOff} has-focus-visible:ring-2 has-focus-visible:ring-pine/30`}>
              <input
                type="radio"
                name="title"
                value={tt.id}
                checked={title === tt.id}
                onChange={() => setTitle(tt.id)}
                className="sr-only"
                required
              />
              {tt.name}
            </label>
          ))}
        </fieldset>
      </Card>

      <Card title={t("attendance.start.studentsStep")}>
        <div className="flex flex-col gap-3" aria-busy={pending}>
          <div role="group" aria-label={t("attendance.start.studentsStep")} className="flex flex-wrap gap-2">
            {SCOPES.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={scope.kind === kind}
                onClick={() => go(kind === "group" || kind === "club" ? { kind, id: null } : { kind })}
                className={`${chip} ${scope.kind === kind ? chipOn : chipOff}`}
              >
                {t(`attendance.start.scope.${kind}`)}
              </button>
            ))}
          </div>
          {(scope.kind === "group" || scope.kind === "club") && (
            <label className={`${label} max-w-xs`}>
              {t(scope.kind === "group" ? "attendance.start.pickGroup" : "attendance.start.pickClub")}
              <select
                value={picked ?? ""}
                onChange={(e) => go({ kind: scope.kind, id: e.target.value ? Number(e.target.value) : null })}
                className={input}
              >
                <option value="">{t("attendance.start.choose")}</option>
                {ofKind(scope.kind).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={pending ? "opacity-60" : undefined}>
            {/* A new scope refills the checklist. */}
            <StudentChecklist key={startHref(scope)} students={candidates} defaultChecked={chosen} />
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <SubmitButton disabled={pending}>
          <Play aria-hidden />
          {t("attendance.start.submit")}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
