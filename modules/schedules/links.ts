// Where Schedules' settings live, as links: sections of Administration's Schedules category.
import { administrationCategoryHref } from "@/lib/module-manifest";

const SETTINGS_HREF = administrationCategoryHref("schedules");

/** Where Holidays are edited. */
export const HOLIDAYS_HREF = `${SETTINGS_HREF}#holidays`;

/** Where Locations are edited. */
export const LOCATIONS_HREF = `${SETTINGS_HREF}#locations`;

/** The Exceptions page with its add dialog open: where another page's "add an Exception" action goes. */
export const ADD_EXCEPTION_HREF = "/exceptions?add=1";
