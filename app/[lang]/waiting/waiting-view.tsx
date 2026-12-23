"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Hourglass, KeyRound, LogOut, PauseCircle, RefreshCw } from "lucide-react";
import { signOut } from "@/app/[lang]/login/actions";
import { checkAccessAction, joinFacilityAction, leaveFacilityAction } from "@/app/[lang]/waiting/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Notice } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { Role } from "@/lib/access";
import { callAction } from "@/lib/call-action";
import type { Message } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";

export type WaitingViewer = {
  email: string;
  role: Role;
  facilityId: number | null;
  facilityName: string | null;
  facilityActive: boolean;
};

const CODE_FIELDS = {
  "errors.invalidFacilityCode": "code",
  "errors.facilityCodeRateLimit": "code",
} as const;

/** How often the waiting room checks by itself whether the User may come in. */
export const ACCESS_CHECK_MS = 30_000;
/** How long "access approved" shows before the app opens. */
const APPROVED_PAUSE_MS = 1_500;

type AccessCheck = { state: "waiting" | "stillWaiting" | "approved"; error?: Message };

/**
 * Checks every ACCESS_CHECK_MS (while the page is visible) and on `checkNow` whether the User may
 * come in; once approved, says so and opens the app. A tap that finds them still waiting says that.
 */
function useAccessCheck(enabled: boolean) {
  const router = useRouter();
  const [check, setCheck] = useState<AccessCheck>({ state: "waiting" });
  const [checking, setChecking] = useState(false);
  const approved = check.state === "approved";
  const inFlight = useRef(false);

  const run = useCallback(async (manual: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (manual) setChecking(true);
    try {
      const result = await callAction(checkAccessAction);
      if (result.approved) setCheck({ state: "approved" });
      else if (manual) setCheck(result.error ? { state: "waiting", error: result.error } : { state: "stillWaiting" });
    } finally {
      inFlight.current = false;
      if (manual) setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || approved) return;
    const id = setInterval(() => {
      if (document.visibilityState !== "hidden") void run(false);
    }, ACCESS_CHECK_MS);
    return () => clearInterval(id);
  }, [enabled, approved, run]);

  useEffect(() => {
    if (!approved) return;
    const id = setTimeout(() => router.replace("/"), APPROVED_PAUSE_MS);
    return () => clearTimeout(id);
  }, [approved, router]);

  return { check, checking, checkNow: () => void run(true) };
}

export function WaitingView({ user }: { user: WaitingViewer }) {
  const { t } = useI18n();
  const isPending = user.role === "pending";
  const facility = user.facilityName ?? "";
  // An unassigned pending User has no one to approve them until they enter a Facility code.
  const access = useAccessCheck(!(isPending && user.facilityId === null));

  if (isPending && user.facilityId === null) {
    return (
      <>
        <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-pine-soft text-pine">
          <KeyRound className="size-6" aria-hidden />
        </span>
        <h1 className="text-xl font-bold">{t("waiting.joinHeading")}</h1>
        <p className="mt-2 text-sm text-mute">{t("waiting.joinBody")}</p>
        <ActionForm action={joinFacilityAction} className="mt-5 flex flex-col gap-3 text-left" fields={CODE_FIELDS}>
          <Field name="code">
            <FieldLabel>{t("waiting.codeLabel")}</FieldLabel>
            <Input
              name="code"
              placeholder={t("waiting.codePlaceholder")}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              className="text-center font-mono tracking-wider uppercase"
            />
            <FieldDescription>{t("waiting.codeHint")}</FieldDescription>
          </Field>
          <SubmitButton variant="primary" className="w-full">
            {t("waiting.joinSubmit")}
          </SubmitButton>
        </ActionForm>
        <p className="mt-4 text-sm">{t("waiting.signedInAs", { email: user.email })}</p>
        <div className="mt-4 flex justify-center">
          <SignOutForm label={t("nav.signOut")} />
        </div>
      </>
    );
  }

  if (isPending) {
    return (
      <>
        <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-warn-soft text-warn">
          <Hourglass className="size-6" aria-hidden />
        </span>
        <h1 className="text-xl font-bold">{t("waiting.heading")}</h1>
        <p className="mt-2 text-sm text-mute">
          {facility ? t("waiting.pendingFacilityBody", { facility }) : t("waiting.body")}
        </p>
        {!user.facilityActive && facility && (
          <div className="mt-4 text-left">
            <Notice tone="warn">{t("waiting.pendingInactiveNotice", { facility })}</Notice>
          </div>
        )}
        <p className="mt-4 text-sm">{t("waiting.signedInAs", { email: user.email })}</p>
        <AccessCheckStatus check={access.check} />
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <CheckAgainButton access={access} label={t("waiting.checkAgain")} />
          <ActionForm action={leaveFacilityAction} className="contents">
            <SubmitButton variant="secondary">{t("waiting.changeFacility")}</SubmitButton>
          </ActionForm>
          <SignOutForm label={t("nav.signOut")} />
        </div>
      </>
    );
  }

  const inactiveFacility = !user.facilityActive;
  // An approved Guest whose last Module was taken away, or whose Modules have no pages yet.
  const isGuest = user.role === "guest";
  const heading = inactiveFacility
    ? t("waiting.facilityInactiveHeading")
    : isGuest
      ? t("waiting.guestHeading")
      : t("waiting.studentHeading");
  const body = inactiveFacility
    ? t("waiting.facilityInactiveBody", { facility })
    : isGuest
      ? t("waiting.guestBody", { facility })
      : facility
        ? t("waiting.studentFacilityBody", { facility })
        : t("waiting.studentBody");

  return (
    <>
      <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-warn-soft text-warn">
        {inactiveFacility ? <PauseCircle className="size-6" aria-hidden /> : <Hourglass className="size-6" aria-hidden />}
      </span>
      <h1 className="text-xl font-bold">{heading}</h1>
      <p className="mt-2 text-sm text-mute">{body}</p>
      <p className="mt-4 text-sm">{t("waiting.signedInAs", { email: user.email })}</p>
      <AccessCheckStatus
        check={access.check}
        stillWaiting={isGuest ? t("waiting.guestStillWaiting") : undefined}
      />
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <CheckAgainButton access={access} label={t("waiting.checkAgain")} />
        <SignOutForm label={t("nav.signOut")} />
      </div>
    </>
  );
}

function CheckAgainButton({ access, label }: { access: ReturnType<typeof useAccessCheck>; label: string }) {
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={access.checkNow}
      disabled={access.checking || access.check.state === "approved"}
    >
      <RefreshCw aria-hidden />
      {label}
    </Button>
  );
}

/** The hint that the page checks by itself, or what the last check found. */
function AccessCheckStatus({ check, stillWaiting }: { check: AccessCheck; stillWaiting?: string }) {
  const { t } = useI18n();
  return (
    <div className="mt-4 text-left">
      {check.state === "approved" ? (
        <Notice tone="ok">{t("waiting.approved")}</Notice>
      ) : check.error ? (
        <Notice>{t.message(check.error)}</Notice>
      ) : check.state === "stillWaiting" ? (
        <Notice tone="info">{stillWaiting ?? t("waiting.stillWaiting")}</Notice>
      ) : (
        <p className="text-center text-xs text-mute">{t("waiting.autoCheck")}</p>
      )}
    </div>
  );
}

function SignOutForm({ label }: { label: string }) {
  return (
    <ActionForm action={() => signOut()}>
      <SubmitButton variant="ghost">
        <LogOut aria-hidden />
        {label}
      </SubmitButton>
    </ActionForm>
  );
}
