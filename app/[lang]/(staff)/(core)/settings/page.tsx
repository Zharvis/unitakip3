import { redirect } from "next/navigation";
import { settingsHref } from "@/lib/module-manifest";

/** Settings opens on its General category; old `/settings#…` links land there too. */
export default function SettingsPage() {
  redirect(settingsHref("general"));
}
