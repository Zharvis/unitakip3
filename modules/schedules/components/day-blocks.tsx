// How a Student account's own Blocks read on My week and on its Home: a large card for now and
// next, and one day's Blocks as a list with times.
import type { I18n } from "@/lib/i18n/core";
import { Badge, Dot } from "@/components/ui";
import type { Block } from "../block";
import type { WeekBlock } from "../board";
import { blockTimes } from "../block-times";

/** One Block as a large card in its room tint: now, or coming up next. */
export function BlockCard({
  heading,
  block,
  when,
  i18n: { t },
  level = 2,
}: {
  heading: string;
  block: Block;
  when: string | null;
  i18n: Pick<I18n, "t">;
  /** The heading's level: 3 inside a card that has its own heading. */
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section
      className="room flex flex-col gap-1 p-4"
      style={{ "--c": block.color ?? undefined } as React.CSSProperties}
    >
      <Heading className="text-sm font-bold text-mute">{heading}</Heading>
      <p className="flex flex-wrap items-center gap-2">
        <Dot color={block.color} />
        <span className="room-ink text-xl font-bold">{block.label}</span>
        {block.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
        {block.club && <Badge>{t("board.club")}</Badge>}
      </p>
      {(block.detail || block.place) && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-mute">
          {block.detail && <span>{block.detail}</span>}
          {block.place && (
            <span className="inline-flex items-center gap-1">
              <Dot color={block.place.color} />
              {block.place.name}
            </span>
          )}
        </p>
      )}
      {when && <p className="text-sm font-semibold">{when}</p>}
    </section>
  );
}

/**
 * One day's Blocks in time order, each with its times; the one going on at `now` (when given) is
 * highlighted.
 */
export function DayBlocks({
  blocks,
  now,
  i18n,
}: {
  blocks: readonly WeekBlock[];
  now?: Date;
  i18n: Pick<I18n, "t" | "f">;
}) {
  const { t, f } = i18n;
  return (
    <ol className="-mx-2 flex flex-col">
      {blocks.map(({ block, startsAt, endsAt }) => {
        const isNow = now !== undefined && Date.parse(startsAt) <= now.getTime() && now.getTime() < Date.parse(endsAt);
        return (
          <li
            key={startsAt}
            aria-current={isNow ? "time" : undefined}
            className={`flex items-baseline gap-3 border-t border-line px-2 py-2 text-sm first:border-t-0 ${
              isNow ? "rounded-[0.75rem] bg-sunken" : ""
            }`}
          >
            <span className={`${f.is12h ? "w-[9.5rem]" : "w-[6.5rem]"} shrink-0 tabular-nums text-mute`}>
              {blockTimes(i18n, { startsAt, endsAt })}
            </span>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              <Dot color={block.color} />
              <span className={block.source === "default" ? "text-mute" : "font-semibold"}>{block.label}</span>
              {block.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
              {block.club && <Badge>{t("board.club")}</Badge>}
              {block.detail && <span className="text-mute">{block.detail}</span>}
              {block.place && (
                <span className="inline-flex items-center gap-1 text-mute">
                  <Dot color={block.place.color} />
                  {block.place.name}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
