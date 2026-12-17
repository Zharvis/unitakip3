import { Suspense } from "react";
import { redirect } from "next/navigation";
import { homePath } from "@/lib/access";
import { landingPath } from "@/modules/registry";
import { requireUser } from "@/lib/auth";
import { pageTitle } from "@/lib/i18n/server";
import { LanguageSwitcher } from "@/components/language-switcher";
import { WaitingView } from "@/app/[lang]/waiting/waiting-view";

export const generateMetadata = pageTitle("waiting.title");

/**
 * Waiting room for signed-in users without access: unassigned `pending` users entering a Facility
 * code, attached `pending` users awaiting Facility admin approval, and approved Facility users
 * without access (unlinked/inactive Student accounts or deactivated Facilities).
 */
export default function WaitingPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-4">
      <div className="w-full max-w-md rounded-[var(--radius-room)] bg-surface p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
        <Suspense>
          <WaitingRoom />
        </Suspense>
      </div>
      <div className="text-sm">
        <LanguageSwitcher />
      </div>
    </main>
  );
}

async function WaitingRoom() {
  const { user } = await requireUser();
  const home = homePath(user);
  if (home !== "/waiting") redirect(landingPath(user));

  return (
    <WaitingView
      user={{
        email: user.email,
        role: user.role,
        facilityId: user.facilityId,
        facilityName: user.facilityName,
        facilityActive: user.facilityActive,
      }}
    />
  );
}
