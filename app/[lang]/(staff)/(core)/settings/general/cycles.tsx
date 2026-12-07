import { ChevronRight } from "lucide-react";
import { DateInput } from "@/components/date-time-inputs";
import { AddRow, EditorActions, EditorDeleteAction, EditorForm, SettingsRow } from "@/components/settings-editor";
import { EntrySummary, SettingsEmpty } from "@/components/settings-layout";
import { Badge, input, label } from "@/components/ui";
import { type Cycle, cycleLabel, isCycleCoveringDay, partitionCycles } from "@/lib/cycles";
import type { I18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import { createCycle, deleteCycle, updateCycle } from "./cycle-actions";

/**
 * Facility Cycles in Settings → General: current and upcoming Cycles listed ascending with the
 * active Cycle badged, and past Cycles tucked inside a collapsed native disclosure below. Admins
 * add, edit in place, and delete Cycles; non-admin staff see the exact same read-only list.
 */
export function CycleRows({
  cycles: all,
  isAdmin,
  i18n,
}: {
  cycles: readonly Cycle[];
  isAdmin: boolean;
  i18n: Pick<I18n, "t" | "f">;
}) {
  const { t, f } = i18n;
  const today = localDayKey(new Date());
  const { currentAndUpcoming, past } = partitionCycles(all, today);

  return (
    <>
      {currentAndUpcoming.length === 0 && <SettingsEmpty>{t("settings.cycles.empty")}</SettingsEmpty>}
      {currentAndUpcoming.map((c) => (
        <CycleRow key={c.id} cycle={c} today={today} isAdmin={isAdmin} i18n={i18n} />
      ))}
      {isAdmin && (
        <AddRow
          id="add-cycle"
          label={t("settings.cycles.addTitle")}
          editor={
            <EditorForm action={createCycle} saveLabel={t("common.add")}>
              <CycleFields t={t} />
            </EditorForm>
          }
        />
      )}
      {past.length > 0 && (
        <details className="group py-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-sm font-semibold text-mute hover:text-ink select-none [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden
              className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90 motion-reduce:transition-none"
            />
            <span>{t("settings.cycles.past")}</span>
            <Badge>{f.number(past.length)}</Badge>
          </summary>
          <div className="mt-2 divide-y divide-line">
            {past.map((c) => (
              <CycleRow key={c.id} cycle={c} today={today} isAdmin={isAdmin} i18n={i18n} />
            ))}
          </div>
        </details>
      )}
    </>
  );
}

function CycleRow({
  cycle,
  today,
  isAdmin,
  i18n,
}: {
  cycle: Cycle;
  today: string;
  isAdmin: boolean;
  i18n: Pick<I18n, "t" | "f">;
}) {
  const { t } = i18n;
  const name = cycleLabel(i18n, cycle);
  const isCurrent = isCycleCoveringDay(cycle, today);

  return (
    <SettingsRow
      id={`cycle-${cycle.id}`}
      editLabel={t("settings.editEntry", { name })}
      editor={
        isAdmin ? (
          <>
            <EditorForm action={updateCycle}>
              <input type="hidden" name="id" value={cycle.id} />
              <CycleFields t={t} cycle={cycle} />
            </EditorForm>
            <EditorActions>
              <EditorDeleteAction
                action={deleteCycle}
                id={cycle.id}
                confirm={t("settings.cycles.deleteConfirm", { cycle: name })}
                label={t("settings.cycles.delete")}
              />
            </EditorActions>
          </>
        ) : undefined
      }
    >
      <EntrySummary>
        <span className="font-medium">{name}</span>
        {isCurrent && <Badge tone="pine">{t("settings.cycles.current")}</Badge>}
      </EntrySummary>
    </SettingsRow>
  );
}

function CycleFields({ t, cycle }: { t: I18n["t"]; cycle?: Cycle }) {
  return (
    <>
      <label className={label}>
        {t("settings.cycles.firstDay")}
        <DateInput name="first_day" required defaultValue={cycle?.firstDay} className={input} />
      </label>
      <label className={label}>
        {t("settings.cycles.lastDay")}
        <DateInput name="last_day" required defaultValue={cycle?.lastDay} className={input} />
      </label>
    </>
  );
}
