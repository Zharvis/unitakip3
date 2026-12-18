import { redirect } from "next/navigation";

/** Redirect-only segment: it never renders UI, so instant-navigation validation can't apply. */
export const instant = false;

/**
 * Scheduled plans (ADR 0018) moved from their own page into the Taslak page's Scheduled
 * publishing section. Duties' own redirect, kept for old bookmarks and Home Screen shortcuts.
 */
export default function PlannedPage() {
  redirect("/duties/draft#planned");
}
