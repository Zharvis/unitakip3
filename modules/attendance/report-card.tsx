import "server-only";
import { requireRollCallAccess } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { homeRates } from "./home-rates";
import { RatesCard } from "./staff-home";

/**
 * The Roll calls page's way on to the Report (ADR 0016): the Attendance rates card of staff Home,
 * above the list (on a phone, below the open Roll calls: the page orders it with `className`). A Roll
 * call taker has no Report: `homeRates` is null for them, so this renders nothing.
 */
export async function ReportCard({ className = "" }: { className?: string }) {
  const [{ supabase }, i18n] = await Promise.all([requireRollCallAccess(), getI18n()]);
  const rates = await homeRates(supabase, new Date());
  return rates && (
    <div className={`print:hidden ${className}`}>
      <RatesCard i18n={i18n} id="report" data={rates} title={i18n.t("attendance.nav.report")} />
    </div>
  );
}
