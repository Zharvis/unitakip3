import { redirect } from "next/navigation";

/** Redirect-only segment: it never renders UI, so instant-navigation validation can't apply. */
export const instant = false;

/** Locations now live in Settings (Schedules); keep old links and bookmarks working. */
export default function LocationsPage() {
  redirect("/settings/schedules#locations");
}
