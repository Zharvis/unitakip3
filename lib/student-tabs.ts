// The Student page's tabs (client-safe): Overview for the Core parts, then one tab per Module that
// offers a Student panel (ADR 0011). The open tab is the `tab` search param.
import { firstParam } from "@/lib/search-params";

/** The search param naming the open tab. */
export const STUDENT_TAB_PARAM = "tab";

/** The tab of the Core parts: details, Student account, memberships, delete. */
export const OVERVIEW_TAB = "overview";

/**
 * The tab the Student page opens: `value` when it names Overview or one of `panelModuleIds` (the
 * Modules offering a Student panel, in Module order), otherwise the first Module's tab. With no
 * such Module there is only Overview.
 */
export function studentTab(value: string | string[] | undefined, panelModuleIds: readonly string[]): string {
  const asked = firstParam(value);
  if (asked !== undefined && (asked === OVERVIEW_TAB || panelModuleIds.includes(asked))) return asked;
  return panelModuleIds[0] ?? OVERVIEW_TAB;
}
