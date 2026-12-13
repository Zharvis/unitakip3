// Settings' layout primitives: a group of related settings under a heading, one setting per row.
// Server- and client-safe; the editing parts live in components/settings-editor.tsx.
import { ScrollToHash } from "@/components/scroll-to-hash";

/**
 * A group of related settings under a heading: one full-width row per setting or entry, thin
 * dividers between them. `id` is the group's anchor (`/administration/<category>#<id>`).
 */
export function SettingsGroup({
  id,
  title,
  description,
  bare = false,
  children,
}: {
  id: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** The content brings its own cards, so it isn't wrapped in the rows card. */
  bare?: boolean;
  children: React.ReactNode;
}) {
  const headingId = `${id}-heading`;
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-20">
      {/* Groups stream in after the browser's own jump to the hash. */}
      <ScrollToHash id={id} />
      <header className="mb-2 px-1">
        <h2 id={headingId} className="text-base font-bold text-ink-strong">
          {title}
        </h2>
        {description && <p className="mt-0.5 text-sm text-mute">{description}</p>}
      </header>
      {bare ? (
        children
      ) : (
        <div className="flex flex-col divide-y divide-line rounded-[var(--radius-room)] bg-surface px-4 shadow-[var(--shadow-card)]">
          {children}
        </div>
      )}
    </section>
  );
}

/** The groups of a Settings category, stacked in one column. */
export function SettingsGroups({ children }: { children: React.ReactNode }) {
  return <div className="flex max-w-3xl flex-col gap-8">{children}</div>;
}

/**
 * What a single-value setting's row shows: its label and description, and its current value
 * (beside them on wide screens, below them on narrow ones).
 */
export function SettingSummary({
  label,
  description,
  value,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  value: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-6">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">{label}</p>
        {description && <p className="mt-0.5 text-sm text-mute">{description}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 text-sm text-ink sm:justify-end">{value}</div>
    </div>
  );
}

/** What a list entry's row shows: the few things that identify it, on one line. */
export function EntrySummary({ children }: { children: React.ReactNode }) {
  return <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">{children}</div>;
}

/** A list with no entries yet, in place of its rows. */
export function SettingsEmpty({ children }: { children: React.ReactNode }) {
  return <p className="py-3 text-sm text-mute">{children}</p>;
}

/** A heading inside a group, above a list that follows a single setting (e.g. the Holiday periods). */
export function SettingsSubheading({ children, description }: { children: React.ReactNode; description?: React.ReactNode }) {
  return (
    <div className="pt-4 pb-2">
      <h3 className="text-sm font-bold text-ink-strong">{children}</h3>
      {description && <p className="mt-0.5 text-sm text-mute">{description}</p>}
    </div>
  );
}
