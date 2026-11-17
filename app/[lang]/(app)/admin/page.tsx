import { Suspense } from "react";
import { Check, Save } from "lucide-react";
import { ROLES, requireStaff, type Role } from "@/lib/auth";
import { check } from "@/lib/action";
import { getSettings } from "@/lib/data";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, PageHeader, input } from "@/components/ui";
import { setRole } from "./actions";

export const generateMetadata = pageTitle("admin.title");

const ROLE_TONE: Record<Role, "slate" | "amber" | "blue" | "red"> = {
  pending: "amber",
  student: "slate",
  staff: "slate",
  admin: "blue",
};

export default async function AdminPage() {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t("admin.title")} />
      <Suspense fallback={<Empty>{t("common.loading")}</Empty>}>
        <AdminConsole />
      </Suspense>
    </>
  );
}

async function AdminConsole() {
  const [{ supabase, staff }, { t, f }] = await Promise.all([requireStaff(), getI18n()]);
  if (staff.role !== "admin") return <Empty>{t("errors.adminOnly")}</Empty>;

  const [settings, { data: users }] = await Promise.all([
    getSettings(supabase),
    supabase.from("profiles").select("id, full_name, email, role, created_at").order("created_at").then(check),
  ]);
  const pending = users.filter((u) => u.role === "pending").reverse(); // newest first

  const who = (u: (typeof users)[number]) => (
    <span className="flex min-w-0 flex-col">
      <span className="flex items-center gap-2 font-medium">
        {u.full_name || u.email}
        {u.id === staff.id && <Badge>{t("admin.you")}</Badge>}
      </span>
      {u.full_name && <span className="truncate text-xs text-slate-500">{u.email}</span>}
    </span>
  );

  return (
    <div className="flex flex-col gap-6">
      <Card title={t("admin.pendingTitle", { count: pending.length })}>
        {pending.length === 0 ? (
          <Empty>{t("admin.noPending")}</Empty>
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-500">{t("admin.pendingNote")}</p>
            <ul className="flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {pending.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center gap-3 py-2">
                  {who(u)}
                  <span className="text-xs text-slate-500">
                    {t("admin.signedUp", { date: f.dateTime(u.created_at, settings.timezone) })}
                  </span>
                  <ActionForm action={setRole} className="ms-auto">
                    <input type="hidden" name="id" value={u.id} />
                    <input type="hidden" name="role" value="staff" />
                    <SubmitButton>
                      <Check aria-hidden />
                      {t("admin.approve")}
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card title={t("admin.usersTitle")}>
        <p className="mb-3 text-sm text-slate-500">{t("admin.usersNote")}</p>
        <ul className="flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 py-2">
              {who(u)}
              <Badge tone={ROLE_TONE[u.role]}>{t(`roles.${u.role}`)}</Badge>
              <ActionForm action={setRole} className="ms-auto flex items-center gap-2">
                <input type="hidden" name="id" value={u.id} />
                <select
                  name="role"
                  defaultValue={u.role}
                  aria-label={t("admin.role")}
                  disabled={u.id === staff.id}
                  className={input}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t(`roles.${r}`)}
                    </option>
                  ))}
                </select>
                {u.id !== staff.id && (
                  <SubmitButton variant="secondary">
                    <Save aria-hidden />
                    {t("common.save")}
                  </SubmitButton>
                )}
              </ActionForm>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
