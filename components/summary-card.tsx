// The card every part of a Home sits in (ADR 0012), and every summary card an area's page shows of
// another page of the area (ADR 0016): a heading the card is labelled by and, optionally, an arrow
// link to the part's own page. Cards come from the Core and from Modules alike, so it lives here
// with the Core's shared components.
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Card, btn } from "@/components/ui";

export function SummaryCard({
  id,
  title,
  link,
  children,
}: {
  /** The card's id, unique on its page: the heading's id is `summary-<id>`. */
  id: string;
  title: ReactNode;
  /**
   * The part's own page. `label` names the link; it shows beside the arrow with `showLabel`,
   * else it is the arrow's accessible name only.
   */
  link?: { href: string; label: string; showLabel?: boolean };
  children: ReactNode;
}) {
  const headingId = `summary-${id}`;
  return (
    <Card
      aria-labelledby={headingId}
      title={<span id={headingId}>{title}</span>}
      actions={
        link && (
          <Link href={link.href} className={btn.ghost} aria-label={link.showLabel ? undefined : link.label}>
            {link.showLabel && link.label}
            <ArrowRight aria-hidden className="rtl:-scale-x-100" />
          </Link>
        )
      }
    >
      {children}
    </Card>
  );
}

/** The rows of a summary card: each a link to what it names, with an optional trailing note. */
export function SummaryRows({ children }: { children: ReactNode }) {
  return <ul className="-my-1 flex flex-col">{children}</ul>;
}

export function SummaryRow({ href, trailing, children }: { href: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <li>
      <Link href={href} className="-mx-2 flex items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-sunken">
        <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
        {trailing && <span className="shrink-0 text-xs text-mute">{trailing}</span>}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-faint rtl:-scale-x-100" />
      </Link>
    </li>
  );
}
