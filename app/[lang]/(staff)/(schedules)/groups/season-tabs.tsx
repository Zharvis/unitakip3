import Link from "next/link";
import { btn } from "@/components/ui";
import { parseId } from "@/lib/action";
import { getI18n } from "@/lib/i18n/server";

type Season = { id: number; name: string };

/** Picks the season to show: the `?season=` param if valid, else the active season, else the first one. */
export function resolveSeason(seasons: Season[], param: string | string[] | undefined, activeId: number | null) {
  const wanted = parseId(param);
  return seasons.find((s) => s.id === wanted)?.id ?? activeId ?? seasons[0]?.id;
}

export async function SeasonTabs({
  seasons,
  current,
  activeId,
  basePath,
}: {
  seasons: Season[];
  current: number | undefined;
  activeId: number | null;
  basePath: string;
}) {
  const { t } = await getI18n();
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
          {s.id === activeId && <span className="text-xs opacity-70">{t("groups.activeTab")}</span>}
        </Link>
      ))}
    </div>
  );
}
