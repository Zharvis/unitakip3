"use client";
// The brief's Duty areas as collapsible sections: collapsed below md, expanded from md up, until
// the viewer toggles one.
import { useState, useSyncExternalStore } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { BriefArea } from "./staff-home-model";

const WIDE = "(width >= 48rem)";
const subscribe = (notify: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

function Area({ area, wide, labels }: { area: BriefArea; wide: boolean; labels: Labels }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  return (
    <Collapsible open={chosen ?? wide} onOpenChange={setChosen}>
      <CollapsibleTrigger className="group flex w-full items-center gap-2 py-1 text-start text-sm font-bold text-ink-strong select-none">
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-mute transition-transform duration-200 group-data-open:rotate-90 rtl:rotate-180 rtl:group-data-open:rotate-90 motion-reduce:transition-none"
        />
        {area.areaName}
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="mt-1 flex flex-col divide-y divide-line text-sm">
          {area.duties.map((duty) => (
            <li key={duty.dutyTypeId} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-3">
              <span className="font-semibold text-ink sm:w-56 sm:shrink-0">
                <span className="text-mute">{duty.code}</span> {duty.name}
              </span>
              {duty.students.length === 0 ? (
                <span className="text-mute">{labels.nobody}</span>
              ) : (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
                  {duty.students.map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-1">
                      {s.name}
                      {!s.isActive && <Badge>{labels.inactive}</Badge>}
                    </span>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

type Labels = { inactive: string; nobody: string };

export function DutyAreas({ areas, labels }: { areas: BriefArea[]; labels: Labels }) {
  // Expanded on the server (and without JS); a phone collapses as it hydrates.
  const wide = useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => true);
  return (
    <div className="flex flex-col gap-2">
      {areas.map((area) => (
        <Area key={area.areaId} area={area} wide={wide} labels={labels} />
      ))}
    </div>
  );
}
