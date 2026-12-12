"use client";

// Read-only list of a Group or Club's Archived plans (newest first), each expandable to its
// read-only weekly timetable preview. Shared by the Group panel
// (strictly read-only) and the plan editor (where follow-up tickets can pass per-archive actions).
import { ChevronRight } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useI18n } from "@/lib/i18n/client";
import { archiveLabel } from "@/modules/schedules/archive-name";
import { WeekView } from "@/modules/schedules/components/weekly-plan";
import type { GroupPlanArchive } from "@/modules/schedules/group-plan";

type Props = {
  archives: GroupPlanArchive[];
  /** Optional per-archive action controls rendered inside each item; omit for read-only views. */
  renderActions?: (archive: GroupPlanArchive) => React.ReactNode;
};

export function ArchivedPlansCard({ archives, renderActions }: Props) {
  const { t, f } = useI18n();
  if (archives.length === 0) return null;

  return (
    <Card
      title={
        <>
          {t("groups.archives.title")} <Badge>{f.number(archives.length)}</Badge>
        </>
      }
    >
      <ul className="flex flex-col divide-y divide-line">
        {archives.map((archive) => {
          const label = archiveLabel(archive, f);
          const actions = renderActions?.(archive);
          return (
            <li key={archive.id} className="py-3 first:pt-0 last:pb-0">
              <Collapsible>
                <CollapsibleTrigger className="group flex w-full flex-wrap items-center gap-x-2.5 gap-y-1 py-1 text-start text-sm select-none">
                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-mute transition-transform duration-200 group-data-open:rotate-90 rtl:rotate-180 rtl:group-data-open:rotate-90 motion-reduce:transition-none"
                  />
                  <span className="font-semibold text-ink-strong">{label}</span>
                  <Badge>{t("groups.archives.entryCount", { count: archive.entry_count })}</Badge>
                  <span className="text-xs text-mute">
                    {t("groups.archives.archivedAt", { time: f.dateTime(archive.archived_at) })}
                  </span>
                </CollapsibleTrigger>
                <CollapsiblePanel className="mt-3 flex flex-col gap-3">
                  {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
                  <WeekView entries={archive.entries} />
                </CollapsiblePanel>
              </Collapsible>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
