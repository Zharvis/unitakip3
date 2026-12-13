import { redirect } from "next/navigation";
import { administrationCategoryHref } from "@/lib/module-manifest";

/** Redirect-only segment: it never renders UI, so instant-navigation validation can't apply. */
export const instant = false;

/** Administration opens on its General category. */
export default function AdministrationPage() {
  redirect(administrationCategoryHref("general"));
}
