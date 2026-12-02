import { redirect } from "next/navigation";
import { settingsHref } from "@/lib/module-manifest";

/** Redirect-only segment: it never renders UI, so instant-navigation validation can't apply. */
export const instant = false;

/** Settings opens on its General category; old `/settings#…` links land there too. */
export default function SettingsPage() {
  redirect(settingsHref("general"));
}
