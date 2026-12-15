"use client";

import { createContext, Suspense, use, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, Tip } from "@/components/ui/tooltip";
import { Badge, btn, Dot } from "@/components/ui";
import { blockPhase } from "@/modules/schedules/block";
import { COARSE_POINTER, useMediaQuery } from "@/lib/device";
import type { WeekBlock } from "@/modules/schedules/board";
import { useI18n } from "@/lib/i18n/client";
import { studentHref } from "@/lib/routes";
import { localWeekday } from "@/lib/time";

/** Each Student's Blocks on the board's shown day (`board.day`), by Student id; null when loading failed. */
export type BoardDays = Record<number, WeekBlock[]> | null;

type DayContext = { days: Promise<BoardDays>; instant: string };

const DayPreviewContext = createContext<DayContext | null>(null);

export function DayPreviewProvider({ value, children }: { value: DayContext; children: React.ReactNode }) {
  return <DayPreviewContext value={value}>{children}</DayPreviewContext>;
}

const OPEN_DELAY = 350;
const CLOSE_DELAY = 80;
/** After a preview closes, the next card opens at once: skimming along a room stays fluid. */
const WARM_MS = 400;
let warmUntil = 0;

/**
 * Wraps a board name card: hovering it with a mouse (or reaching its link by keyboard) shows the
 * Student's whole day under the card. Touch has no hover, so where the primary pointer is coarse
 * the card also gets a day control (passed to `children` as `action`, for beside the name) that
 * opens the same day in a sheet; a tap on the name still opens the Student.
 */
export function DayPreview({
  studentId,
  studentPublicId,
  name,
  children,
}: {
  studentId: number;
  studentPublicId: string;
  name: string;
  children: (describedBy?: string, action?: React.ReactNode) => React.ReactNode;
}) {
  const ctx = use(DayPreviewContext);
  const { t } = useI18n();
  const id = useId();
  const coarse = useMediaQuery(COARSE_POINTER);
  const [anchor, setAnchor] = useState<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [isOpen, setIsOpen] = useState(false);
  const [sheet, setSheet] = useState(false);

  const open = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setIsOpen(true), delay);
  };
  const close = (delay = 0) => {
    clearTimeout(timer.current);
    const done = () => {
      setIsOpen((was) => {
        if (was) warmUntil = Date.now() + WARM_MS;
        return false;
      });
    };
    if (delay) timer.current = setTimeout(done, delay);
    else done();
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  // An open preview doesn't follow the page: scrolling or resizing puts it away (so does Escape,
  // which the tooltip reports itself).
  useEffect(() => {
    if (!isOpen) return;
    const dismiss = () => close();
    window.addEventListener("scroll", dismiss, { capture: true, passive: true });
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, { capture: true });
      window.removeEventListener("resize", dismiss);
    };
  }, [isOpen]);

  if (!ctx) return children();

  const dayLabel = t("board.dayFor", { name });
  // 44px to hit with a thumb, laid over the card's top end corner so the card stays as dense;
  // above the name link's full-card hit area. Its focus isn't the link's, so it opens no preview.
  const action = coarse ? (
    <Tip label={dayLabel}>
      <Button
        aria-label={dayLabel}
        aria-haspopup="dialog"
        onClick={() => setSheet(true)}
        onFocus={(e) => e.stopPropagation()}
        className="relative z-[1] -mt-2 -mb-4 -me-3 ms-auto flex size-11 shrink-0 cursor-pointer items-start justify-center pt-2.5 rounded-[var(--radius-card)] text-mute hover:text-ink [&_svg]:size-4"
      >
        <CalendarClock aria-hidden />
      </Button>
    </Tip>
  ) : undefined;

  return (
    <>
      <div
        ref={setAnchor}
        className="grid"
        onPointerEnter={(e) => e.pointerType === "mouse" && open(Date.now() < warmUntil ? 0 : OPEN_DELAY)}
        onPointerLeave={(e) => e.pointerType === "mouse" && close(CLOSE_DELAY)}
        // A click navigates away; don't leave the preview hanging over the transition.
        onPointerDown={() => close()}
        onFocus={(e) => e.target.matches(":focus-visible") && open(0)}
        onBlur={() => close()}
      >
        {children(isOpen ? id : undefined, action)}
      </div>
      {/* Opened by the card's own hover and focus above (the whole card is the target, not one
          control), so it has no trigger part: the name link points at it with `describedBy`. */}
      <Tooltip
        open={isOpen}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <TooltipContent
          id={id}
          anchor={anchor}
          align="start"
          collisionPadding={8}
          className="max-h-(--available-height) w-80 !max-w-[calc(100vw-1rem)] overflow-hidden !rounded-[1rem] !bg-surface !p-1.5 !font-normal !text-ink transition-[opacity,translate] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] data-starting-style:-translate-y-1 data-starting-style:opacity-0 data-[side=top]:data-starting-style:translate-y-1 motion-reduce:transition-none"
        >
          {isOpen && (
            <Suspense fallback={<DayBones />}>
              <DaySchedule studentId={studentId} days={ctx.days} instant={ctx.instant} />
            </Suspense>
          )}
        </TooltipContent>
      </Tooltip>
      {/* Outside the card's wrapper: focus moving into the sheet mustn't open the hover preview behind it. */}
      {sheet && (
        <Dialog title={name} onClose={() => setSheet(false)} swipeToClose>
          <div className="-mx-2 -mt-2">
            <Suspense fallback={<DayBones />}>
              <DaySchedule studentId={studentId} days={ctx.days} instant={ctx.instant} />
            </Suspense>
          </div>
          <Link href={studentHref(studentPublicId)} className={`${btn.secondary} self-start`}>
            {t("board.openStudent")}
          </Link>
        </Dialog>
      )}
    </>
  );
}

/** The Student's day as a list, current block marked: the one list both the preview and the sheet show. */
function DaySchedule({
  studentId,
  days,
  instant,
}: {
  studentId: number;
  days: Promise<BoardDays>;
  instant: string;
}) {
  const { t, f } = useI18n();
  const all = use(days);
  const blocks = all?.[studentId];

  return (
    <>
      <p className="flex items-baseline gap-2 px-2 pt-1.5 pb-1 text-xs font-bold text-mute">
        {t("board.daySchedule")}
        {blocks?.[0] && (
          <span className="ms-auto font-semibold">
            {f.weekday(localWeekday(blocks[0].startsAt), "short")} {f.date(blocks[0].startsAt)}
          </span>
        )}
      </p>
      {!blocks?.length ? (
        <p className="px-2 pt-0.5 pb-1.5 text-xs text-mute">{t(all ? "next.none" : "board.dayError")}</p>
      ) : (
        <ol className="flex flex-col">
          {blocks.map((d) => {
            const phase = blockPhase(d, instant);
            const current = phase === "now";
            const past = phase === "past";
            const { block } = d;
            const extra = [block.detail, block.place?.name].filter(Boolean).join(" · ");
            return (
              <li
                key={d.startsAt}
                className={`grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-x-1 rounded-[0.625rem] px-2 py-1 text-xs ${
                  current ? "room" : ""
                }`}
                style={current ? ({ "--c": block.color ?? undefined } as React.CSSProperties) : undefined}
                aria-current={current ? "time" : undefined}
              >
                <time
                  dateTime={d.startsAt}
                  className={current ? "font-bold text-ink" : past ? "text-faint" : "font-semibold text-mute"}
                >
                  {f.time(d.startsAt)}
                </time>
                <span className="flex min-w-0 items-center gap-1.5">
                  <Dot color={block.color} />
                  <span
                    className={`truncate text-[0.8125rem] ${
                      current ? "room-ink font-bold" : past ? "text-mute" : "font-semibold text-ink"
                    }`}
                  >
                    {block.label}
                    {extra && <span className="font-normal text-mute"> · {extra}</span>}
                  </span>
                  {block.oneOff && <Badge tone="red">{t("board.oneOff")}</Badge>}
                  {block.club && <Badge>{t("board.club")}</Badge>}
                  {current && <span className="sr-only">({t("board.dayNow")})</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

/** The preview's shape while the day streams in: a heading bone and four rows. */
function DayBones() {
  const widths = ["62%", "48%", "70%", "55%"];
  return (
    <div aria-hidden className="flex flex-col gap-2.5 px-2 py-2">
      <span className="bone block h-2.5 w-24" />
      {widths.map((w) => (
        <span key={w} className="flex items-center gap-3">
          <span className="bone block h-2.5 w-9" />
          <span className="bone block h-2.5" style={{ width: w }} />
        </span>
      ))}
    </div>
  );
}
