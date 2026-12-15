import "server-only";
import { requireStaff } from "@/lib/auth";
import * as groups from "@/lib/groups";
import { getI18n } from "@/lib/i18n/server";
import { SummaryCard, SummaryRow, SummaryRows } from "@/components/summary-card";
import { Dot } from "@/components/ui";

/**
 * The Students page's way on to the Roster's other pages (ADR 0016): a card each for the Groups
 * and the Clubs, listing them with their member counts; each row opens the Group or Club, the
 * card's arrow the whole list.
 */
export async function GroupCards() {
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const [groupList, clubList] = await Promise.all([groups.list(supabase, "group"), groups.list(supabase, "club")]);
  const card = (id: "groups" | "clubs", items: groups.GroupListItem[]) => (
    <SummaryCard id={id} title={t(`nav.${id}`)} link={{ href: `/${id}`, label: t(`nav.${id}`) }}>
      {items.length === 0 ? (
        <p className="text-sm text-mute">{t(`${id}.empty`)}</p>
      ) : (
        <SummaryRows>
          {items.map((g) => (
            <SummaryRow key={g.id} href={`/${id}/${g.publicId}`} trailing={t("groups.memberCount", { count: g.memberCount })}>
              <Dot color={g.color} />
              <span className="truncate font-semibold">{g.name}</span>
            </SummaryRow>
          ))}
        </SummaryRows>
      )}
    </SummaryCard>
  );
  return (
    <div className="mt-6 flex flex-col gap-4 print:hidden">
      {card("groups", groupList)}
      {card("clubs", clubList)}
    </div>
  );
}
