import type { Metadata } from "next";
import { Suspense } from "react";
import { Plus, Save, Sun, SunDim, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getSeasons, getSettings } from "@/lib/data";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Empty, PageHeader, input, label } from "@/components/ui";
import { createSeason, deleteSeason, setActiveSeason, setHolidayMode, setRole, setTimezone } from "./actions";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <Suspense fallback={<Empty>Loading…</Empty>}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";
  const [settings, seasons, profiles] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    supabase.from("profiles").select("id, full_name, email, role, created_at").order("created_at").then(check),
  ]);

  if (!isAdmin) {
    return (
      <Card>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-slate-500">Active season</dt>
          <dd>{settings.active_season?.name ?? "none"}</dd>
          <dt className="text-slate-500">Holiday mode</dt>
          <dd>{settings.holiday_mode ? "on" : "off"}</dd>
          <dt className="text-slate-500">Time zone</dt>
          <dd>{settings.timezone}</dd>
        </dl>
        <p className="mt-4 text-sm text-slate-500">Only admins can change these settings.</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title="Holiday mode">
        <p className="mb-3 text-sm text-slate-500">
          While on, every student’s uni plan is paused, so students show at group activities or at the facility.
          One-off entries still apply.
        </p>
        <ActionForm action={setHolidayMode} className="flex items-center gap-3">
          <input type="hidden" name="on" value={String(!settings.holiday_mode)} />
          {settings.holiday_mode ? <Badge tone="amber">ON</Badge> : <Badge>off</Badge>}
          <SubmitButton variant={settings.holiday_mode ? "primary" : "secondary"}>
            {settings.holiday_mode ? <SunDim aria-hidden /> : <Sun aria-hidden />}
            {settings.holiday_mode ? "End holiday mode" : "Start holiday mode"}
          </SubmitButton>
        </ActionForm>
      </Card>

      <Card title="Active season">
        <p className="mb-3 text-sm text-slate-500">Group plans of the active season are shown on the board.</p>
        <ActionForm action={setActiveSeason} className="flex flex-wrap items-end gap-3">
          <select name="season_id" defaultValue={settings.active_season_id ?? ""} className={input}>
            <option value="">— none —</option>
            {seasons.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <SubmitButton variant="secondary">Switch</SubmitButton>
        </ActionForm>
      </Card>

      <Card title="Seasons">
        {seasons.length === 0 ? (
          <Empty>No seasons yet.</Empty>
        ) : (
          <ul className="mb-4 flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {seasons.map((s) => (
              <li key={s.id} className="flex items-center gap-2 py-1.5">
                <span className="font-medium">{s.name}</span>
                {s.id === settings.active_season_id && <Badge tone="blue">active</Badge>}
                <ActionForm
                  action={deleteSeason}
                  confirm={`Delete season “${s.name}” and all group plans for it?`}
                  className="ml-auto"
                >
                  <input type="hidden" name="id" value={s.id} />
                  <SubmitButton variant="dangerIcon" title="Delete season">
                    <Trash2 aria-hidden />
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={createSeason} resetOnSuccess className="flex flex-wrap items-end gap-3">
          <label className={label}>
            Name
            <input name="name" required placeholder="e.g. Spring" className={input} />
          </label>
          <label className={label}>
            Order
            <input name="sort_order" type="number" defaultValue={seasons.length + 1} className={`${input} w-20`} />
          </label>
          <SubmitButton>
            <Plus aria-hidden />
            Add season
          </SubmitButton>
        </ActionForm>
      </Card>

      <Card title="Time zone">
        <ActionForm action={setTimezone} className="flex flex-wrap items-end gap-3">
          <label className={label}>
            IANA time zone
            <input name="timezone" required defaultValue={settings.timezone} className={input} />
          </label>
          <SubmitButton variant="secondary">
            <Save aria-hidden />
            Save
          </SubmitButton>
        </ActionForm>
      </Card>

      <Card title="Staff" className="md:col-span-2">
        <p className="mb-3 text-sm text-slate-500">
          New staff accounts are created in the Supabase dashboard (Authentication → Users → Add user). They appear
          here as teachers.
        </p>
        <ul className="flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {profiles.data.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="font-medium">{p.full_name || p.email}</span>
              {p.full_name && <span className="text-slate-500">{p.email}</span>}
              {p.id === staff.id && <Badge>you</Badge>}
              <ActionForm action={setRole} className="ml-auto flex items-center gap-2">
                <input type="hidden" name="id" value={p.id} />
                <select name="role" defaultValue={p.role} className={input}>
                  <option value="teacher">Teacher</option>
                  <option value="admin">Admin</option>
                </select>
                <SubmitButton variant="secondary">
            <Save aria-hidden />
            Save
          </SubmitButton>
              </ActionForm>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
