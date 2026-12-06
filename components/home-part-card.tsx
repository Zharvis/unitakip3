// The card every part of a Student account's Home sits in (ADR 0012): a heading the card is
// labelled by and, optionally, an arrow link to the part's own page. Parts come from the Core and
// from Modules alike, so it lives here with the Core's shared components.
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Card, btn } from "@/components/ui";

export function HomePartCard({
  id,
  title,
  link,
  children,
}: {
  /** The part's id, unique on Home: the heading's id is `home-<id>`. */
  id: string;
  title: ReactNode;
  /**
   * The part's own page. `label` names the link; it shows beside the arrow with `showLabel`,
   * else it is the arrow's accessible name only.
   */
  link?: { href: string; label: string; showLabel?: boolean };
  children: ReactNode;
}) {
  const headingId = `home-${id}`;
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
