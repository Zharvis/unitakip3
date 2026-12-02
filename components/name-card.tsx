import Link from "next/link";

/**
 * A student's name card: the signature element of the design. White, small, placed inside a
 * room (`.room`) or a plain list. Two type sizes only: the name, and everything else.
 *
 * - `tags`: Badges after the name (one-off, paused).
 * - `detail` / `time`: the reason line; `time` sits tight against the card edge in ink.
 * - `footer`: a third line, e.g. what comes next.
 * - `describedBy`: ids of extra description for the link (the board's day preview).
 * - `action`: a secondary control at the end of the name line, above the link's card-wide hit
 *   area (the board's day control on touch).
 */
export function NameCard({
  name,
  href,
  tags,
  action,
  detail,
  time,
  footer,
  describedBy,
  className = "",
}: {
  name: React.ReactNode;
  href?: string;
  tags?: React.ReactNode;
  action?: React.ReactNode;
  detail?: React.ReactNode;
  time?: React.ReactNode;
  footer?: React.ReactNode;
  describedBy?: string;
  className?: string;
}) {
  return (
    <div
      className={`relative flex min-w-0 flex-col gap-px rounded-[var(--radius-card)] bg-surface px-3 py-2 shadow-[var(--shadow-card)] transition-shadow duration-200 has-[a:hover]:shadow-[var(--shadow-lift)] ${className}`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {/* The name stays whole: tags that don't fit beside it drop below it instead of cutting it. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {href ? (
            <Link
              href={href}
              aria-describedby={describedBy}
              className="truncate text-[0.84375rem] font-semibold after:absolute after:inset-0 after:rounded-[var(--radius-card)] hover:underline"
            >
              {name}
            </Link>
          ) : (
            <span className="truncate text-[0.84375rem] font-semibold">{name}</span>
          )}
          {tags}
        </div>
        {action}
      </div>
      {(detail || time) && (
        <div className="flex min-w-0 items-baseline gap-2 text-xs text-mute">
          <span className="flex min-w-0 items-center gap-1 truncate">{detail}</span>
          {time && <span className="ms-auto shrink-0 font-semibold text-ink">{time}</span>}
        </div>
      )}
      {footer && <div className="flex min-w-0 items-center gap-1.5 truncate text-xs text-mute">{footer}</div>}
    </div>
  );
}
