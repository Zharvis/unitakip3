import { redirect } from "next/navigation";

/** Locations now live in Settings (Schedules); keep old links and bookmarks working. */
export default function LocationsPage() {
  redirect("/settings/schedules#locations");
}
