// The Core's needs-attention part of staff Home (ADR 0016): a row of chips, one per thing that
// waits (waiting Uni plan submissions, open Roll calls, Duty plan gaps, and pending Users for
// admins), each linking to the page that handles it. Modules offer their items through the registry
// (`attention`, which also gives the navigation its count badges); the part is hidden while nothing waits.
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { isFacilityAdminRole } from "@/lib/access";
import { needsAttention, staffHomePart, type AttentionItem, type StaffHomeContext } from "@/lib/staff-home";
import * as users from "@/lib/users";
import { Card } from "@/components/ui";

/** The Modules' attention items for `ctx`, in Module order (the registry supplies this; it never throws). */
export type ModuleAttention = (ctx: StaffHomeContext) => Promise<AttentionItem[]>;

export const needsAttentionPart = (moduleItems: ModuleAttention) =>
  staffHomePart({
    id: "needs-attention",
    order: 10,
    async load(ctx) {
      const isAdmin = isFacilityAdminRole(ctx.viewer.role);
      const [items, pending] = await Promise.all([moduleItems(ctx), isAdmin ? users.countPending(ctx.supabase) : 0]);
      const row = needsAttention(items, {
        isAdmin,
        pendingUsers: { count: pending, label: ctx.i18n.t("nav.pendingUsers", { count: pending }) },
      });
      return row.length > 0 ? row : null;
    },
    Part: ({ data, ctx: { i18n } }) => (
      <Card aria-label={i18n.t("staffHome.needsAttention")}>
        <ul className="flex flex-wrap items-center gap-2">
          <li aria-hidden className="text-warn [&_svg]:size-4">
            <AlertCircle />
          </li>
          {data.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                className="inline-flex min-h-10 items-center rounded-full bg-warn-soft px-3.5 py-2 text-sm font-semibold text-warn transition-colors hover:brightness-95"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    ),
  });
