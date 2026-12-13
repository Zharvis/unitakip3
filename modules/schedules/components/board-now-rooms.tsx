"use client";

// The rooms of staff Home's board-now part: who should be in each room right now, read-only, with
// the Group filter. The filter is local to the part (Home has no URL state for it); the full board
// at /board keeps the time picker, search and the day previews.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Dot } from "@/components/ui";
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectTrigger } from "@/components/ui/select";
import { groupSections } from "@/lib/group-sections";
import { kindSections } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { studentHref } from "@/lib/routes";
import { arrangeRooms } from "@/modules/schedules/board-rooms";
import type { BoardNowData, BoardNowStudent } from "@/modules/schedules/board-now";

type Props = Pick<BoardNowData, "students" | "locations" | "groups">;

export function BoardNowRooms({ students, locations, groups }: Props) {
  const { t, f } = useI18n();
  const [groupId, setGroupId] = useState<number | null>(null);
  const arranged = useMemo(
    () => arrangeRooms({ locations, students, query: "", groupId, compare: f.compare }),
    [locations, students, groupId, f],
  );
  const roomGroups = useMemo(() => groups.filter((g) => g.kind === "group"), [groups]);
  const occupied = [...(arranged.main ? [arranged.main] : []), ...arranged.side];
  const filterSections = useMemo(
    () => kindSections(groups.toSorted((a, b) => f.compare(a.name, b.name))).filter((s) => s.items.length > 0),
    [groups, f],
  );

  return (
    <div className="flex flex-col gap-3">
      <Select
        value={groups.find((g) => g.id === groupId)?.publicId ?? ""}
        onValueChange={(next) => setGroupId(groups.find((g) => g.publicId === next)?.id ?? null)}
      >
        <SelectTrigger aria-label={t("board.groupFilter")} className="self-start">
          {groups.find((g) => g.id === groupId)?.name ?? t("board.allStudents")}
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="">{t("board.allStudents")}</SelectItem>
          {filterSections.map((s) => (
            <SelectGroup key={s.kind}>
              <SelectGroupLabel>{t(s.label)}</SelectGroupLabel>
              {s.items.map((g) => (
                <SelectItem key={g.publicId} value={g.publicId}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>

      <div className="grid items-start gap-3 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]">
        {occupied.map(({ location, students }) => (
          <section
            key={location.id}
            className="room p-3"
            style={{ "--c": location.color ?? undefined } as React.CSSProperties}
            aria-label={location.name}
          >
            <header className="flex items-baseline gap-2 px-1 pb-2">
              <h3 className="room-ink truncate text-base font-bold">{location.name}</h3>
              <span className="room-ink ms-auto text-xl leading-none font-bold">{f.number(students.length)}</span>
            </header>
            <ul className="flex flex-col gap-3">
              {groupSections(students, roomGroups, f.compare).map(({ group, students }) => (
                <li key={group?.id ?? "none"}>
                  {group && (
                    <p className="flex items-center gap-1.5 px-1 pb-1 text-xs font-bold text-mute">
                      <Dot color={group.color} />
                      <span className="truncate">{group.name}</span>
                    </p>
                  )}
                  <ul className="flex flex-col gap-1">
                    {students.map((s) => (
                      <li key={s.id}>
                        <StudentLine s={s} />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {arranged.empty.map(({ location }) => (
          <section
            key={location.id}
            className="room room-quiet flex items-center gap-2 px-3.5 py-2.5"
            style={{ "--c": location.color ?? undefined } as React.CSSProperties}
            aria-label={location.name}
          >
            <Dot color={location.color} />
            <h3 className="truncate text-sm font-bold">{location.name}</h3>
            <span className="ms-auto text-base leading-none font-bold text-faint">{f.number(0)}</span>
          </section>
        ))}
      </div>

      {arranged.noUniPlan.length > 0 && (
        <p className="text-xs text-mute">
          {t("board.noUniPlan")}: {arranged.noUniPlan.map((s) => s.name).join(", ")}. {t("board.noUniPlanNote")}
        </p>
      )}
    </div>
  );
}

function StudentLine({ s }: { s: BoardNowStudent }) {
  const { t, f } = useI18n();
  const reason = s.block.source === "default" ? null : s.block.detail ? `${s.block.label} · ${s.block.detail}` : s.block.label;
  return (
    <Link
      href={studentHref(s.publicId)}
      className="flex min-w-0 items-baseline gap-2 rounded-[var(--radius-card)] bg-surface px-3 py-1.5 text-sm shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-lift)]"
    >
      <span className="truncate font-semibold text-ink">{s.name}</span>
      {reason && <span className="truncate text-xs text-mute">{reason}</span>}
      {s.endsAt && <span className="ms-auto shrink-0 text-xs text-mute">{t("board.untilTime", { time: f.time(s.endsAt) })}</span>}
    </Link>
  );
}
