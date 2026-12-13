import { redirect } from "next/navigation";

/** Redirect-only segment: it never renders UI, so instant-navigation validation can't apply. */
export const instant = false;

/**
 * Locations moved into Administration -> Schedules. This is Schedules' own redirect, kept for old
 * bookmarks and Home Screen shortcuts: the Core's legacy-URL table (lib/access.ts) names no Module URL.
 */
export default function LocationsPage() {
  redirect("/administration/schedules#locations");
}
