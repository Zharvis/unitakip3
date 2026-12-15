// Loading placeholders that keep the shape of the page they stand in for: white things stay
// white with their Card shadow, rooms stay tinted, and only the text becomes soft bones. The
// shimmer lives in app/globals.css (`.skeleton`, `.bone`).

/** One placeholder line or shape. Size it with height and width utilities. */
export function Bone({ className = "", style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden className={`bone block shrink-0 ${className}`} style={style} />;
}

/**
 * Wraps a placeholder layout: announces `label` once to screen readers and hides the shapes.
 * It fades in after a short delay, so a fast load never flashes it.
 */
export function Skeleton({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="status" className={`skeleton ${className}`}>
      <span className="sr-only">{label}</span>
      <div aria-hidden className="contents">
        {children}
      </div>
    </div>
  );
}

// Fixed widths, so the bones look like varied text without changing between renders.
const NAME_W = ["w-[72%]", "w-[58%]", "w-[80%]", "w-[64%]", "w-[52%]", "w-[76%]", "w-[60%]"];
const META_W = ["w-[54%]", "w-[42%]", "w-[60%]", "w-[48%]", "w-[38%]"];
const pick = (list: string[], i: number) => list[i % list.length];

/** A NameCard with bones for its three lines; same box, so nothing jumps when names arrive. */
export function SkeletonNameCard({ i = 0 }: { i?: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-px rounded-[var(--radius-card)] bg-surface px-3 py-2 shadow-[var(--shadow-card)]">
      <div className="flex h-[1.18rem] items-center">
        <Bone className={`h-2.5 ${pick(NAME_W, i)}`} />
      </div>
      <div className="flex h-4 items-center gap-2">
        <Bone className="size-2.5" />
        <Bone className={`h-2 ${pick(META_W, i + 2)}`} />
        <Bone className="ms-auto h-2 w-7" />
      </div>
      <div className="flex h-4 items-center gap-1.5">
        <Bone className="size-2.5" />
        <Bone className={`h-2 ${pick(META_W, i + 1)}`} />
      </div>
    </div>
  );
}

/** A board room: tinted in the neutral room colour, a heading and `cards` placeholder cards. */
export function SkeletonRoom({ cards }: { cards: number }) {
  return (
    <section className="room p-3.5">
      <header className="flex items-center gap-2 px-1 pb-3">
        <Bone className="h-3.5 w-28" />
        <Bone className="h-2.5 w-14" />
        <Bone className="ms-auto h-[1.625rem] w-8 rounded-lg" />
      </header>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-2">
        {Array.from({ length: cards }, (_, i) => (
          <SkeletonNameCard key={i} i={i} />
        ))}
      </div>
    </section>
  );
}

function SkeletonEmptyRoom({ w }: { w: string }) {
  return (
    <div className="room room-quiet flex items-center gap-2 px-4 py-2.5">
      <Bone className="size-2.5" />
      <Bone className={`h-3 ${w}`} />
      <Bone className="ms-auto h-4 w-3 rounded-md" />
    </div>
  );
}

/** The live board while it loads: controls, status line (Group filter; headcount on phones), the fullest room and the others. */
export function BoardSkeleton({ label }: { label: string }) {
  return (
    <Skeleton label={label} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_36rem] flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex flex-col gap-2">
            <Bone className="h-7 w-[4.5rem] rounded-lg" />
            <Bone className="h-2.5 w-24" />
          </div>
          <Bone className="h-8 w-[4.75rem]" />
          <div className="h-8 w-40 rounded-[0.75rem] bg-surface shadow-[var(--shadow-card)]" />
          <Bone className="h-1.5 min-w-40 flex-1" />
        </div>
        <div className="order-first flex h-8 w-full items-center rounded-full bg-surface ps-9 shadow-[var(--shadow-card)] lg:order-none lg:w-64">
          <Bone className="h-2.5 w-32" />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex h-[1.375rem] items-center rounded-full bg-surface px-2.5 shadow-[var(--shadow-card)]">
          <Bone className="h-2.5 w-20" />
        </div>
        <Bone className="h-2.5 w-36 lg:hidden" />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.55fr_1fr]">
        <div className="contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-4">
          <div className="order-1 lg:order-none">
            <SkeletonRoom cards={5} />
          </div>
          <div className="order-1 lg:order-none">
            <SkeletonRoom cards={3} />
          </div>
          <div className="order-3 grid gap-2 sm:grid-cols-2 lg:order-none">
            <SkeletonEmptyRoom w="w-20" />
            <SkeletonEmptyRoom w="w-24" />
          </div>
        </div>
        <div className="order-2 lg:order-none lg:col-start-1 lg:row-start-1">
          <SkeletonRoom cards={16} />
        </div>
      </div>
    </Skeleton>
  );
}

const ROW_W = ["w-40", "w-32", "w-48", "w-36", "w-28", "w-44"];

/** A Card holding a list or table: a heading and `rows` rows split by hairlines. */
function SkeletonListCard({ rows }: { rows: number }) {
  return (
    <div className="rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)]">
      <Bone className="mb-4 h-3.5 w-32" />
      <div className="divide-y divide-line">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex h-11 items-center gap-3">
            <Bone className={`h-2.5 ${pick(ROW_W, i)}`} />
            <Bone className={`hidden h-2.5 sm:block ${pick(ROW_W, i + 3)}`} />
            <Bone className="ms-auto h-2.5 w-14" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** List pages (students, locations, history, submissions, settings, admin). */
export function ListSkeleton({ label, rows = 8 }: { label: string; rows?: number }) {
  return (
    <Skeleton label={label}>
      <SkeletonListCard rows={rows} />
    </Skeleton>
  );
}

const MATRIX_NAME_W = ["w-28", "w-24", "w-32", "w-20", "w-28", "w-24", "w-32", "w-20"];

/**
 * The staff Duties page while it loads: the round's header card, the workspace toolbar (view
 * switch and drawer buttons, then the filters) and the Round Matrix with its name column.
 */
export function DutiesSkeleton({ label }: { label: string }) {
  return (
    <Skeleton label={label} className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2.5">
          <Bone className="h-3.5 w-44" />
          <Bone className="h-2.5 w-56 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Bone className="h-9 w-32" />
          <Bone className="h-9 w-28" />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Bone className="h-9 w-44" />
          <div className="flex gap-2">
            <Bone className="h-9 w-28" />
            <Bone className="h-9 w-24" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="h-9 w-36 rounded-[0.75rem] bg-surface shadow-[var(--shadow-card)]" />
          <div className="flex h-9 min-w-[11rem] flex-1 items-center rounded-full bg-surface ps-9 shadow-[var(--shadow-card)] sm:max-w-xs sm:flex-initial sm:basis-80">
            <Bone className="h-2.5 w-24" />
          </div>
          <Bone className="h-2.5 w-28" />
        </div>
      </div>

      <div className="overflow-hidden rounded-[var(--radius-room)] bg-surface shadow-[var(--shadow-card)]">
        <div className="flex items-center border-b border-line px-4 py-2.5">
          <Bone className="h-2.5 w-40" />
        </div>
        <div className="divide-y divide-line">
          {MATRIX_NAME_W.map((w, i) => (
            <div key={i} className="flex h-10 items-center">
              <div className="flex h-full w-[10.5rem] shrink-0 items-center border-e border-line px-3 sm:w-[14rem]">
                <Bone className={`h-2.5 ${i === 0 ? "w-16" : w}`} />
              </div>
              <div className="flex min-w-0 flex-1 items-center gap-6 overflow-hidden px-4">
                {Array.from({ length: 6 }, (_, c) => (
                  <Bone key={c} className={`h-2.5 ${(i + c) % 3 === 0 ? "w-24" : "w-20"}`} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Skeleton>
  );
}

/**
 * The Duties page's archive card while it loads: the same box, so the page doesn't grow when it
 * arrives. Hidden from screen readers: DutiesSkeleton above already announces the loading.
 */
export function DutiesArchiveSkeleton() {
  return (
    <div aria-hidden className="skeleton mt-6 print:hidden">
      <SkeletonListCard rows={3} />
    </div>
  );
}

/** The group list: room tiles in the same 1 / 2 / 3 column grid. */
export function TilesSkeleton({ label, tiles = 6 }: { label: string; tiles?: number }) {
  return (
    <Skeleton label={label} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: tiles }, (_, i) => (
        <div key={i} className="room flex flex-col p-4">
          <div className="flex h-6 items-center gap-2">
            <Bone className="size-2.5" />
            <Bone className={`h-3.5 ${pick(ROW_W, i)}`} />
          </div>
          <Bone className="mt-2.5 h-2.5 w-[70%]" />
          <Bone className="mt-3.5 h-2 w-24" />
        </div>
      ))}
    </Skeleton>
  );
}

/** The weekly plan grid: a framed week with a few blocks, as a Card. */
function SkeletonWeek() {
  const blocks = [
    { col: 1, top: 18, h: 22 },
    { col: 1, top: 52, h: 16 },
    { col: 2, top: 30, h: 28 },
    { col: 3, top: 12, h: 18 },
    { col: 3, top: 60, h: 20 },
    { col: 4, top: 36, h: 24 },
    { col: 5, top: 20, h: 30 },
  ];
  return (
    <div className="rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)]">
      <Bone className="mb-4 h-3.5 w-28" />
      <div className="relative h-72 overflow-hidden rounded-[0.75rem] border border-line">
        <div className="grid h-full grid-cols-7 divide-x divide-line">
          {Array.from({ length: 7 }, (_, d) => (
            <div key={d} className="flex justify-center pt-2.5">
              <Bone className="h-2 w-6" />
            </div>
          ))}
        </div>
        {blocks.map((b, i) => (
          <Bone
            key={i}
            className="absolute rounded-[0.5rem]"
            // Columns are sevenths; inset each block a little from its column edges.
            style={{
              insetInlineStart: `calc(${(b.col / 7) * 100}% + 4px)`,
              width: `calc(${100 / 7}% - 8px)`,
              top: `${b.top}%`,
              height: `${b.h}%`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

/** Detail pages (a student, a group, a submission): back link, title, a strip, the week. */
export function DetailSkeleton({ label, header = true }: { label: string; header?: boolean }) {
  return (
    <Skeleton label={label} className="flex flex-col gap-6">
      {header && (
        <div className="flex flex-wrap items-center gap-3">
          <Bone className="h-2.5 w-20" />
          <Bone className="h-5 w-48 rounded-lg" />
          <Bone className="ms-auto h-8 w-24" />
        </div>
      )}
      <div className="room flex flex-col gap-3 p-4">
        <Bone className="h-3.5 w-40" />
        <Bone className="h-2.5 w-[55%]" />
      </div>
      <SkeletonWeek />
    </Skeleton>
  );
}
