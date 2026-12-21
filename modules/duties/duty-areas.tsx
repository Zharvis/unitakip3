// The brief's Duty areas: each a heading over its Duty types and their Students, always shown.
import { Badge } from "@/components/ui";
import type { BriefArea } from "./staff-home-model";
import { dutyAreaKey } from "./duty-order";

function Area({ area, labels }: { area: BriefArea; labels: Labels }) {
  return (
    <section aria-label={area.areaName ?? labels.reps}>
      <h3 className="py-1 text-sm font-bold text-ink-strong">{area.areaName ?? labels.reps}</h3>
      <ul className="mt-1 flex flex-col divide-y divide-line text-sm">
        {area.duties.map((duty) => (
          <li key={duty.dutyTypeId} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-3">
            <span className="font-semibold text-ink sm:w-56 sm:shrink-0">
              {duty.name}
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
    </section>
  );
}

type Labels = { inactive: string; nobody: string; reps: string };

export function DutyAreas({ areas, labels }: { areas: BriefArea[]; labels: Labels }) {
  return (
    <div className="flex flex-col gap-2">
      {areas.map((area) => (
        <Area key={dutyAreaKey(area)} area={area} labels={labels} />
      ))}
    </div>
  );
}
