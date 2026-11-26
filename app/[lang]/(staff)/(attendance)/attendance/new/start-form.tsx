"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Play, SlidersHorizontal } from "lucide-react";
import type { GroupKind } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, btn, input, label } from "@/components/ui";
import { StudentChecklist, type ChecklistStudent } from "@/modules/attendance/components/student-checklist";
import { startRollCall } from "../actions";

/** The scope the URL chose; a Group, Club or Location scope may not have picked one yet. */
export type ScopeChoice = { kind: "everyone" | "selection" } | { kind: "group" | "club" | "location"; id: number | null };

const SCOPES = ["everyone", "group", "club", "location", "selection"] as const;

/** The URL parameter a scope's pick goes in. */
const pickParam = (kind: "group" | "club" | "location") => (kind === "location" ? "location" : "group");

const PICK_LABEL = {
  group: "attendance.start.pickGroup",
  club: "attendance.start.pickClub",
  location: "attendance.start.pickLocation",
} as const;

function startHref(scope: ScopeChoice) {
  const p = new URLSearchParams({ scope: scope.kind });
  if ("id" in scope && scope.id !== null) p.set(pickParam(scope.kind), String(scope.id));
  return `/attendance/new?${p}`;
}

const chip =
  "inline-flex min-h-10 cursor-pointer items-center rounded-full px-4 text-sm font-semibold shadow-[var(--shadow-card)] transition-[background-color,color,box-shadow] hover:shadow-[var(--shadow-lift)]";
const chipOn = "bg-pine text-on-pine";
const chipOff = "bg-surface text-ink";

/**
 * The start step: pick a title chip (no free text) and start. A Roll call takes every active
 * student unless asked otherwise: "Choose other students" opens the scopes (the page refills the
 * checklist from the URL) and the adjustable checklist.
 */
export function StartForm({
  titles,
  groups,
  locations,
  scope,
  candidates,
  chosen,
}: {
  titles: readonly { id: number; name: string }[];
  groups: readonly { id: number; name: string; color: string | null; kind: GroupKind }[];
  /** Every Location, in the board's order (Facility, Uni, then by name). */
  locations: readonly { id: number; name: string }[];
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
  const picked = "id" in scope ? scope.id : null;
  const ofKind = (kind: GroupKind) => groups.filter((g) => g.kind === kind).sort((a, b) => f.compare(a.name, b.name));
  const options = scope.kind === "location" ? locations : scope.kind === "group" || scope.kind === "club" ? ofKind(scope.kind) : [];
  // Everyone is the usual case, so the other scopes stay folded away until someone asks for them.
  const [choosing, setChoosing] = useState(scope.kind !== "everyone");
  const showChoice = choosing || scope.kind !== "everyone";

  return (
    <ActionForm action={startRollCall} className="flex flex-col gap-4">
      <input type="hidden" name="scope" value={scope.kind} />
      {"id" in scope && picked !== null && <input type="hidden" name={pickParam(scope.kind)} value={picked} />}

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
        {showChoice ? (
          <div className="flex flex-col gap-3" aria-busy={pending}>
            <div role="group" aria-label={t("attendance.start.studentsStep")} className="flex flex-wrap gap-2">
              {SCOPES.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={scope.kind === kind}
                  onClick={() => go(kind === "everyone" || kind === "selection" ? { kind } : { kind, id: null })}
                  className={`${chip} ${scope.kind === kind ? chipOn : chipOff}`}
                >
                  {t(`attendance.start.scope.${kind}`)}
                </button>
              ))}
            </div>
            {"id" in scope && (
              <label className={`${label} max-w-xs`}>
                {t(PICK_LABEL[scope.kind])}
                <select
                  value={picked ?? ""}
                  onChange={(e) => go({ kind: scope.kind, id: e.target.value ? Number(e.target.value) : null })}
                  className={input}
                >
                  <option value="">{t("attendance.start.choose")}</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                {scope.kind === "location" && <span className="text-xs font-normal text-mute">{t("attendance.start.locationHint")}</span>}
              </label>
            )}
            <div className={pending ? "opacity-60" : undefined}>
              {/* A new scope refills the checklist. */}
              <StudentChecklist key={startHref(scope)} students={candidates} groups={ofKind("group")} defaultChecked={chosen} />
            </div>
            <button
              type="button"
              className={`${btn.ghost} self-start`}
              onClick={() => {
                setChoosing(false);
                if (scope.kind !== "everyone") go({ kind: "everyone" });
              }}
            >
              {t("attendance.start.backToAll")}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold">{t("attendance.start.allStudents", { count: chosen.length })}</p>
            {chosen.map((id) => (
              <input key={id} type="hidden" name="students" value={id} />
            ))}
            <button type="button" className={btn.ghost} onClick={() => setChoosing(true)}>
              <SlidersHorizontal aria-hidden />
              {t("attendance.start.chooseOther")}
            </button>
          </div>
        )}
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
