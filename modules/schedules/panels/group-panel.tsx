import "server-only";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { Card, Empty, btn } from "@/components/ui";
import { KIND } from "@/lib/group-kind";
import type { GroupPanelProps } from "@/modules/registry";
import { ArchivedPlansCard } from "../components/archived-plans";
import { WeekView } from "../components/weekly-plan";
import * as groupPlan from "../group-plan";

/**
 * Schedules' Group panel (ADR 0011), on the page of a Group or Club: its active weekly plan,
 * read-only with a link to the plan editor, and its Archived plans. The page has already found the
 * Group under its kind.
 */
export async function GroupPanel({ supabase, i18n: { t }, group: { id, publicId, kind } }: GroupPanelProps) {
  const [entries, archives] = await Promise.all([groupPlan.of(supabase, id), groupPlan.archives(supabase, id)]);
  return (
    <>
      <Card
        title={t("groups.weeklyPlan")}
        actions={
          <Link href={`${KIND[kind].path}/${publicId}/plan`} className={btn.secondary}>
            <Pencil aria-hidden />
            {t("common.edit")}
          </Link>
        }
      >
        {entries.length === 0 ? <Empty>{t("groups.noEntries")}</Empty> : <WeekView entries={entries} />}
      </Card>

      {archives.length > 0 && <ArchivedPlansCard archives={archives} />}
    </>
  );
}
