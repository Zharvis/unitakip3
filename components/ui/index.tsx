// Shared Tailwind class strings and layout primitives. Colours come from the tokens in
// app/globals.css; see DESIGN.md for when to use which. The controls themselves (Button, Input,
// Select, Dialog, ...) are the ui-sdk parts styled in this folder, one file per component.

const btnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-[background-color,color,box-shadow] disabled:opacity-50 disabled:cursor-not-allowed data-disabled:opacity-50 data-disabled:cursor-not-allowed cursor-pointer [&_svg]:size-4 [&_svg]:shrink-0";

export const btn = {
  /** One per view: the main action. */
  primary: `${btnBase} bg-pine text-on-pine hover:bg-pine-hover`,
  secondary: `${btnBase} bg-surface text-ink shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-lift)]`,
  /** The chosen one of a few tabs or the pressed state of a toggle: a selection, not an action, so never pine. */
  current: `${btnBase} bg-ink-strong text-surface`,
  danger: `${btnBase} text-danger hover:bg-danger-soft`,
  ghost: `${btnBase} text-mute hover:bg-sunken hover:text-ink`,
  /** Icon-only ghost button (e.g. edit a row, close a dialog). Give it an `aria-label` and wrap it in a `Tip`. */
  ghostIcon: `${btnBase} !px-1.5 text-mute hover:bg-sunken hover:text-ink`,
  /** Icon-only destructive button (e.g. remove a row). Give it an `aria-label` and wrap it in a `Tip`. */
  dangerIcon: `${btnBase} !px-1.5 text-danger hover:bg-danger-soft`,
};

/** Back link shown above detail pages. */
export const backLink = "inline-flex items-center gap-1 text-sm font-semibold text-mute hover:text-ink hover:underline";

export const input =
  "rounded-[0.75rem] border-0 bg-surface px-3 py-1.5 text-sm text-ink shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)] focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-pine/30 user-invalid:ring-2 user-invalid:ring-danger/60 aria-invalid:ring-2 aria-invalid:ring-danger/60";

export const label = "flex flex-col gap-1 text-xs font-bold text-mute";

/**
 * Whether a select, menu or popover inside `el` is open. An editor that closes on Escape checks it first:
 * those popups close on Escape from a document listener, which runs after the editor's own handler.
 */
export function popupOpenIn(el: Element) {
  return el.querySelector('[aria-haspopup][aria-expanded="true"]') !== null;
}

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
          {title && <h2 className="text-base font-bold text-ink-strong">{title}</h2>}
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
      <h1 className="text-2xl font-bold tracking-[-0.01em] text-ink-strong">{title}</h1>
      {children}
    </div>
  );
}

export function Dot({ color }: { color: string | null | undefined }) {
  return (
    <span
      aria-hidden
      className="dot inline-block size-2.5 shrink-0 rounded-full"
      style={color ? ({ "--c": color } as React.CSSProperties) : undefined}
    />
  );
}

export type BadgeTone = "neutral" | "pine" | "ok" | "warn" | "danger" | "info" | "slate" | "blue" | "amber" | "red";

/** Small pill tag. Semantic tones (`neutral`, `pine`, `ok`, `warn`, `danger`, `info`) with legacy aliases (`slate`, `blue`, `amber`, `red`). */
export function Badge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: BadgeTone }) {
  const tones: Record<BadgeTone, string> = {
    neutral: "bg-sunken text-mute",
    slate: "bg-sunken text-mute",
    pine: "bg-pine-soft text-pine",
    blue: "bg-pine-soft text-pine",
    ok: "bg-ok-soft text-ok",
    warn: "bg-warn-soft text-warn",
    amber: "bg-warn-soft text-warn",
    danger: "bg-danger-soft text-danger",
    red: "bg-danger-soft text-danger",
    info: "bg-info-soft text-info",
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

export type NoticeTone = "danger" | "warn" | "ok" | "info" | "red" | "amber";

/**
 * Inline notice for page-level feedback (errors, warnings, confirmations, or info). A line of text
 * by default; `block` for one holding paragraphs or a list (a div, its children stacked).
 */
export function Notice({ children, tone = "danger", block = false }: { children: React.ReactNode; tone?: NoticeTone; block?: boolean }) {
  const isError = tone === "danger" || tone === "red";
  const tones: Record<NoticeTone, string> = {
    danger: "bg-danger-soft text-danger",
    red: "bg-danger-soft text-danger",
    warn: "bg-warn-soft text-warn",
    amber: "bg-warn-soft text-warn",
    ok: "bg-ok-soft text-ok",
    info: "bg-info-soft text-info",
  };
  const Tag = block ? "div" : "p";
  return (
    <Tag role={isError ? "alert" : "status"} className={`rounded-2xl px-4 py-3 text-sm font-semibold ${block ? "flex flex-col gap-2" : ""} ${tones[tone]}`}>
      {children}
    </Tag>
  );
}
