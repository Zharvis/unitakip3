"use client";

import { useEffect, useRef } from "react";

/**
 * A page that can't show its content: one centred panel with an icon, a heading, a line of text and
 * the ways on. Inside a shell it sits in the shell's own `<main>`; `standalone` adds one, for the
 * pages outside every shell. The heading takes focus when it appears, so a screen reader reads it
 * and the next Tab starts from it.
 */
export function StatusPanel({
  tone,
  icon,
  title,
  body,
  note,
  standalone = false,
  children,
}: {
  tone: "neutral" | "danger";
  /** A 24px lucide icon, `aria-hidden`. */
  icon: React.ReactNode;
  title: string;
  body: string;
  note?: React.ReactNode;
  standalone?: boolean;
  children: React.ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const panel = (
    <div
      className="mx-auto my-6 w-full max-w-md rounded-[var(--radius-room)] bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:my-12 sm:p-8"
    >
      <span
        className={`mx-auto mb-4 flex size-12 items-center justify-center rounded-full ${
          tone === "danger" ? "bg-danger-soft text-danger" : "bg-sunken text-mute"
        }`}
      >
        {icon}
      </span>
      <h1 ref={heading} tabIndex={-1} className="text-xl font-bold text-balance text-ink-strong outline-none">
        {title}
      </h1>
      <p className="mt-2 text-sm text-pretty text-mute">{body}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div>
      {note && <p className="mt-6 text-xs break-words text-faint">{note}</p>}
    </div>
  );
  return standalone ? <main className="flex flex-1 flex-col justify-center px-4">{panel}</main> : panel;
}
