import type { Metadata } from "next";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { getLocations } from "@/lib/data";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, PageHeader, input, label } from "@/components/ui";
import { createLocation, deleteLocation, setDefaultLocation, updateLocation } from "./actions";

export const metadata: Metadata = { title: "Locations" };

export default function LocationsPage() {
  return (
    <>
      <PageHeader title="Locations" />
      <Suspense fallback={<Empty>Loading…</Empty>}>
        <LocationList />
      </Suspense>
    </>
  );
}

function LocationFields({ l }: { l?: { name: string; kind: string; address: string | null; color: string | null } }) {
  return (
    <>
      <label className={label}>
        Name
        <input name="name" required defaultValue={l?.name} className={input} />
      </label>
      <label className={label}>
        Type
        <select name="kind" defaultValue={l?.kind ?? "external"} className={input}>
          <option value="external">External</option>
          <option value="internal">Internal</option>
        </select>
      </label>
      <label className={label}>
        Address
        <input name="address" defaultValue={l?.address ?? ""} placeholder="optional" className={input} />
      </label>
      <label className={label}>
        Colour
        <input name="color" type="color" defaultValue={l?.color ?? "#2563eb"} className={`${input} h-9 w-14 p-1`} />
      </label>
    </>
  );
}

async function LocationList() {
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";
  const locations = await getLocations(supabase);

  return (
    <div className="flex flex-col gap-6">
      {isAdmin && (
        <Card title="Add location">
          <ActionForm action={createLocation} resetOnSuccess className="flex flex-wrap items-end gap-3">
            <LocationFields />
            <SubmitButton>Add</SubmitButton>
          </ActionForm>
        </Card>
      )}

      <Card>
        <p className="mb-3 text-sm text-slate-500">
          The <strong>default</strong> location is where students are shown when nothing is scheduled (normally the
          facility itself).
        </p>
        {locations.length === 0 ? (
          <Empty>No locations yet.</Empty>
        ) : (
          <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
            {locations.map((l) =>
              isAdmin ? (
                <li key={l.id} className="flex flex-wrap items-end gap-3 py-3">
                  <ActionForm action={updateLocation} className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="id" value={l.id} />
                    <LocationFields l={l} />
                    <SubmitButton variant="secondary">Save</SubmitButton>
                  </ActionForm>
                  {l.is_default ? (
                    <Badge tone="blue">default</Badge>
                  ) : (
                    <>
                      <ActionForm action={setDefaultLocation}>
                        <input type="hidden" name="id" value={l.id} />
                        <SubmitButton variant="ghost">Make default</SubmitButton>
                      </ActionForm>
                      <ActionForm action={deleteLocation} confirm={`Delete “${l.name}”?`}>
                        <input type="hidden" name="id" value={l.id} />
                        <SubmitButton variant="danger">Delete</SubmitButton>
                      </ActionForm>
                    </>
                  )}
                </li>
              ) : (
                <li key={l.id} className="flex items-center gap-2 py-2 text-sm">
                  <Dot color={l.color} />
                  <span className="font-medium">{l.name}</span>
                  <span className="text-slate-500">{l.kind}</span>
                  {l.address && <span className="text-slate-500">· {l.address}</span>}
                  {l.is_default && <Badge tone="blue">default</Badge>}
                </li>
              ),
            )}
          </ul>
        )}
      </Card>
    </div>
  );
}
