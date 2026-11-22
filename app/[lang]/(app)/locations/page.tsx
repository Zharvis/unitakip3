import { redirect } from "next/navigation";

/** Locations now live on the Settings page; keep old links and bookmarks working. */
export default function LocationsPage() {
  redirect("/settings#locations");
}
