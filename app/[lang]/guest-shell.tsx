import { Suspense, cache } from "react";
import { requireGuest } from "@/lib/auth";
import { AppShell, ShellSessionSync } from "@/components/app-shell";
import { UserMenu } from "@/components/user-menu";
import { manifests, shellLanding } from "@/modules/registry";

/** Where the wordmark goes: "/", which opens the Guest's first Module. */
const LANDING = shellLanding("guest");

/**
 * The Guest shell (ADR 0021): the same sidebar on a computer and tab bar on phones, holding only the
 * Modules the Guest has access to, the account menu and the Facility's name. No Home, search or
 * Onboarding. The (guest) route group's layout.
 */
export function GuestShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      shell="guest"
      landing={LANDING}
      modules={manifests}
      sessionBridge={
        <Suspense fallback={null}>
          <GuestSessionBridge />
        </Suspense>
      }
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <GuestMenu />
        </Suspense>
      }
    >
      {children}
    </AppShell>
  );
}

/** The signed-in Guest, loaded once per request. */
const loadGuest = cache(async () => (await requireGuest()).user);

async function GuestSessionBridge() {
  const { moduleAccess, facilityName } = await loadGuest();
  return (
    <ShellSessionSync
      counts={{}}
      isAdmin={false}
      moduleAccess={moduleAccess}
      pendingUsers={0}
      unread={0}
      facilityName={facilityName}
    />
  );
}

async function GuestMenu() {
  const { fullName, email, facilityName } = await loadGuest();
  return <UserMenu name={fullName} email={email} facilityName={facilityName} />;
}
