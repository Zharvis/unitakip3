import { ChevronRight } from "lucide-react";
import { AddRow, EditorActions, EditorDeleteAction, EditorForm, SettingsRow } from "@/components/settings-editor";
import { EntrySummary, SettingsEmpty } from "@/components/settings-layout";
import { Badge } from "@/components/ui";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { type Cycle, cycleLabel, isCycleCoveringDay, partitionCycles } from "@/lib/cycles";
import type { I18n } from "@/lib/i18n/core";
import { localDayKey } from "@/lib/time";
import { createCycle, deleteCycle, updateCycle } from "./cycle-actions";
import { CycleRangeCalendar } from "./cycle-range-calendar";

/**
 * Facility Cycles in Settings → General: current and upcoming Cycles listed ascending with the
 * active Cycle badged, and past Cycles tucked inside a collapsed disclosure below. Admins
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
        <CycleRow key={c.id} cycle={c} allCycles={all} today={today} isAdmin={isAdmin} i18n={i18n} />
      ))}
      {isAdmin && (
        <AddRow
          id="add-cycle"
          label={t("settings.cycles.addTitle")}
          editor={
            <EditorForm action={createCycle} saveLabel={t("common.add")}>
              <CycleRangeCalendar cycles={all} today={today} />
            </EditorForm>
          }
        />
      )}
      {past.length > 0 && (
        <Collapsible className="py-3">
          <CollapsibleTrigger className="group flex w-full items-center gap-2 py-1 text-start text-sm font-semibold text-mute select-none hover:text-ink">
            <ChevronRight
              aria-hidden
              className="size-4 shrink-0 transition-transform duration-200 group-data-open:rotate-90 motion-reduce:transition-none rtl:rotate-180 rtl:group-data-open:rotate-90"
            />
            <span>{t("settings.cycles.past")}</span>
            <Badge>{f.number(past.length)}</Badge>
          </CollapsibleTrigger>
          <CollapsiblePanel className="mt-2 divide-y divide-line">
            {past.map((c) => (
              <CycleRow key={c.id} cycle={c} allCycles={all} today={today} isAdmin={isAdmin} i18n={i18n} />
            ))}
          </CollapsiblePanel>
        </Collapsible>
      )}
    </>
  );
}

function CycleRow({
  cycle,
  allCycles,
  today,
  isAdmin,
  i18n,
}: {
  cycle: Cycle;
  allCycles: readonly Cycle[];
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
              <CycleRangeCalendar cycles={allCycles} today={today} cycle={cycle} />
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
