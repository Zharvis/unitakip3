import Link from "next/link";
import { btn } from "@/components/ui";

type Season = { id: string; name: string };

/** Picks the season to show: the `?season=` param if valid, else the active season, else the first one. */
export function resolveSeason(seasons: Season[], param: string | string[] | undefined, activeId: string | null) {
  return (
    (typeof param === "string" && seasons.some((s) => s.id === param) && param) || activeId || seasons[0]?.id
  );
}

export function SeasonTabs({
  seasons,
  current,
  activeId,
  basePath,
}: {
  seasons: Season[];
  current: string | undefined;
  activeId: string | null;
  basePath: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {seasons.map((s) => (
        <Link
          key={s.id}
          href={`${basePath}?season=${s.id}`}
          scroll={false}
          className={s.id === current ? btn.primary : btn.secondary}
        >
          {s.name}
          {s.id === activeId && <span className="text-xs opacity-70">(active)</span>}
        </Link>
      ))}
    </div>
  );
}
