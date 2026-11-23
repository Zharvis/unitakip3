"use client";

import { createContext, Suspense, use, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { Dialog } from "@/components/dialog";
import { Badge, btn, Dot } from "@/components/ui";
import { blockPhase } from "@/lib/block";
import type { WeekBlock } from "@/lib/board";
import { useI18n } from "@/lib/i18n/client";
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

const WIDTH = 320;
const GAP = 6;
const EDGE = 8;

type Place = { left: number; width: number; maxHeight: number } & ({ top: number } | { bottom: number });

const COARSE = "(pointer: coarse)";
function subscribeCoarse(cb: () => void) {
  const mq = window.matchMedia(COARSE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** Whether the primary pointer is coarse (a finger); false while server rendering. */
const useCoarsePointer = () =>
  useSyncExternalStore(
    subscribeCoarse,
    () => window.matchMedia(COARSE).matches,
    () => false,
  );

/**
 * Wraps a board name card: hovering it with a mouse (or reaching its link by keyboard) shows the
 * Student's whole day under the card. Touch has no hover, so where the primary pointer is coarse
 * the card also gets a day control (passed to `children` as `action`, for beside the name) that
 * opens the same day in a sheet; a tap on the name still opens the Student.
 */
export function DayPreview({
  studentId,
  name,
  href,
  children,
}: {
  studentId: number;
  name: string;
  href: string;
  children: (describedBy?: string, action?: React.ReactNode) => React.ReactNode;
}) {
  const ctx = use(DayPreviewContext);
  const { t } = useI18n();
  const id = useId();
  const coarse = useCoarsePointer();
  const anchor = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [place, setPlace] = useState<Place | null>(null);
  const [sheet, setSheet] = useState(false);

  const open = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => anchor.current && setPlace(placeBelow(anchor.current)), delay);
  };
  const close = (delay = 0) => {
    clearTimeout(timer.current);
    const done = () => {
      setPlace((p) => {
        if (p) warmUntil = Date.now() + WARM_MS;
        return null;
      });
    };
    if (delay) timer.current = setTimeout(done, delay);
    else done();
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  // An open preview follows nothing: scrolling, resizing or Escape put it away.
  const isOpen = place !== null;
  useEffect(() => {
    if (!isOpen) return;
    const dismiss = () => close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("scroll", dismiss, { capture: true, passive: true });
    window.addEventListener("resize", dismiss);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", dismiss, { capture: true });
      window.removeEventListener("resize", dismiss);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  if (!ctx) return children();

  const dayLabel = t("board.dayFor", { name });
  // 44px to hit with a thumb, laid over the card's top end corner so the card stays as dense;
  // above the name link's full-card hit area. Its focus isn't the link's, so it opens no preview.
  const action = coarse ? (
    <button
      type="button"
      aria-label={dayLabel}
      aria-haspopup="dialog"
      title={dayLabel}
      onClick={() => setSheet(true)}
      onFocus={(e) => e.stopPropagation()}
      className="relative z-[1] -mt-2 -mb-4 -me-3 ms-auto flex size-11 shrink-0 cursor-pointer items-start justify-center pt-2.5 rounded-[var(--radius-card)] text-mute hover:text-ink [&_svg]:size-4"
    >
      <CalendarClock aria-hidden />
    </button>
  ) : undefined;

  return (
    <>
      <div
        ref={anchor}
        className="grid"
        onPointerEnter={(e) => e.pointerType === "mouse" && open(Date.now() < warmUntil ? 0 : OPEN_DELAY)}
        onPointerLeave={(e) => e.pointerType === "mouse" && close(CLOSE_DELAY)}
        // A click navigates away; don't leave the preview hanging over the transition.
        onPointerDown={() => close()}
        onFocus={(e) => e.target.matches(":focus-visible") && open(0)}
        onBlur={() => close()}
      >
        {children(isOpen ? id : undefined, action)}
        {place &&
          createPortal(
            <div
              id={id}
              role="tooltip"
              className={`pointer-events-none fixed z-50 overflow-hidden rounded-[1rem] bg-surface p-1.5 shadow-[var(--shadow-lift)] transition-[opacity,translate] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] starting:opacity-0 motion-reduce:transition-none ${
                "top" in place ? "starting:-translate-y-1" : "starting:translate-y-1"
              }`}
              style={place}
            >
              <Suspense fallback={<DayBones />}>
                <DaySchedule studentId={studentId} days={ctx.days} instant={ctx.instant} />
              </Suspense>
            </div>,
            document.body,
          )}
      </div>
      {/* Outside the card's wrapper: React events bubble out of portals, and focus moving into the
          sheet mustn't open the hover preview behind it. */}
      {sheet && (
        <Dialog title={name} onClose={() => setSheet(false)}>
          <div className="-mx-2 -mt-2">
            <Suspense fallback={<DayBones />}>
              <DaySchedule studentId={studentId} days={ctx.days} instant={ctx.instant} />
            </Suspense>
          </div>
          <Link href={href} className={`${btn.secondary} self-start`}>
            {t("board.openStudent")}
          </Link>
        </Dialog>
      )}
    </>
  );
}

/** Under the card, aligned to its start edge; above it when the space below is short. */
function placeBelow(el: HTMLElement): Place {
  const r = el.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const width = Math.min(WIDTH, vw - 2 * EDGE);
  const start = getComputedStyle(el).direction === "rtl" ? r.right - width : r.left;
  const left = Math.min(Math.max(EDGE, start), vw - width - EDGE);
  const below = vh - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  return below < 220 && above > below
    ? { left, width, bottom: vh - r.top + GAP, maxHeight: above }
    : { left, width, top: r.bottom + GAP, maxHeight: below };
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
