import "server-only";
import { requireRollCallAccess } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { homeRates } from "./home-rates";
import { RatesCard } from "./staff-home";

/**
 * The Roll calls page's way on to the Report (ADR 0016): the Attendance rates card of staff Home,
 * above the list. A Roll call taker has no Report, so for them it renders nothing.
 */
export async function ReportCard() {
  const [{ supabase, isStaff }, i18n] = await Promise.all([requireRollCallAccess(), getI18n()]);
  const rates = isStaff ? await homeRates(supabase, new Date()) : null;
  return rates && (
    <div className="mb-4 print:hidden">
      <RatesCard i18n={i18n} id="report" data={rates} title={i18n.t("attendance.nav.report")} />
    </div>
  );
}
