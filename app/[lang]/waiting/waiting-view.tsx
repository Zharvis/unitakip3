"use client";

import Link from "next/link";
import { Hourglass, KeyRound, LogOut, PauseCircle, RefreshCw } from "lucide-react";
import { signOut } from "@/app/[lang]/login/actions";
import { joinFacilityAction, leaveFacilityAction } from "@/app/[lang]/waiting/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Notice, btn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { Role } from "@/lib/access";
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

export function WaitingView({ user }: { user: WaitingViewer }) {
  const { t } = useI18n();
  const isPending = user.role === "pending";
  const facility = user.facilityName ?? "";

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
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href="/" className={btn.secondary}>
            <RefreshCw aria-hidden />
            {t("waiting.checkAgain")}
          </Link>
          <ActionForm action={leaveFacilityAction} className="contents">
            <SubmitButton variant="secondary">{t("waiting.changeFacility")}</SubmitButton>
          </ActionForm>
          <SignOutForm label={t("nav.signOut")} />
        </div>
      </>
    );
  }

  const inactiveFacility = !user.facilityActive;
  const heading = inactiveFacility ? t("waiting.facilityInactiveHeading") : t("waiting.studentHeading");
  const body = inactiveFacility
    ? t("waiting.facilityInactiveBody", { facility })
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
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/" className={btn.secondary}>
          <RefreshCw aria-hidden />
          {t("waiting.checkAgain")}
        </Link>
        <SignOutForm label={t("nav.signOut")} />
      </div>
    </>
  );
}

function SignOutForm({ label }: { label: string }) {
  return (
    <form action={signOut}>
      <Button type="submit" variant="ghost">
        <LogOut aria-hidden />
        {label}
      </Button>
    </form>
  );
}
