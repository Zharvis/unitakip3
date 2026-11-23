// Shared Tailwind class strings and layout primitives. Colours come from the tokens in
// app/globals.css; see DESIGN.md for when to use which.

const btnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-[background-color,color,box-shadow] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer [&_svg]:size-4 [&_svg]:shrink-0";

export const btn = {
  /** One per view: the main action. */
  primary: `${btnBase} bg-pine text-on-pine hover:bg-pine-hover`,
  secondary: `${btnBase} bg-surface text-ink shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-lift)]`,
  danger: `${btnBase} text-danger hover:bg-danger-soft`,
  ghost: `${btnBase} text-mute hover:bg-sunken hover:text-ink`,
  /** Icon-only ghost button (e.g. edit a row, close a dialog). Pass a `title` and `aria-label`. */
  ghostIcon: `${btnBase} !px-1.5 text-mute hover:bg-sunken hover:text-ink`,
  /** Icon-only destructive button (e.g. remove a row). Pass a `title` for screen readers. */
  dangerIcon: `${btnBase} !px-1.5 text-danger hover:bg-danger-soft`,
};

/** Back link shown above detail pages. */
export const backLink = "inline-flex items-center gap-1 text-sm font-semibold text-mute hover:text-ink hover:underline";

export const input =
  "rounded-[0.75rem] border-0 bg-surface px-3 py-1.5 text-sm text-ink shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)] focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-pine/30";

export const label = "flex flex-col gap-1 text-xs font-bold text-mute";

/** A plain white panel for forms and detail sections. Never nest one inside another. */
export function Card({
  title,
  actions,
  children,
  className = "",
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section {...props} className={`rounded-[var(--radius-room)] bg-surface p-4 shadow-[var(--shadow-card)] ${className}`}>
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-bold">{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold tracking-[-0.01em]">{title}</h1>
      {children}
    </div>
  );
}

export function Dot({ color }: { color: string | null | undefined }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: color ?? "var(--room-default)" }}
    />
  );
}

/** Small pill tag. `red` marks one-off entries, `amber` paused or waiting states, `slate` Club blocks. */
export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: "slate" | "amber" | "blue" | "red" }) {
  const tones = {
    slate: "bg-sunken text-mute",
    amber: "bg-warn-soft text-warn",
    blue: "bg-pine-soft text-pine",
    red: "bg-danger-soft text-danger",
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-px text-[0.6875rem] font-bold whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-mute">{children}</p>;
}

/** Inline notice for errors and warnings that belong to the page, not a form field. */
export function Notice({ children, tone = "red" }: { children: React.ReactNode; tone?: "red" | "amber" }) {
  return (
    <p
      role={tone === "red" ? "alert" : "status"}
      className={`rounded-2xl px-4 py-3 text-sm font-semibold ${tone === "red" ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn"}`}
    >
      {children}
    </p>
  );
}
