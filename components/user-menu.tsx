"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bell, Download, LogOut, Palette, Settings } from "lucide-react";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { signOut } from "@/app/[lang]/login/actions";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemePicker } from "@/components/theme-picker";
import { COARSE_POINTER, useMediaQuery } from "@/lib/device";
import { promptInstall, useInstallMode, useRunningAsApp, type InstallMode } from "@/lib/install-prompt";
import {
  subscribeCurrentDevice,
  syncAppBadge,
  unsubscribeCurrentDevice,
  useNotificationPermission,
} from "@/lib/push-client";
import { pushReminderEligible } from "@/lib/reminder";
import { useReminder, type ReminderKind } from "@/lib/reminder-client";
import { saveSubscriptionAction } from "@/app/[lang]/inbox-actions";

const row =
  "flex w-full items-center gap-2.5 rounded-[0.625rem] px-2.5 py-2 text-sm font-semibold transition-colors [&_svg]:size-4 [&_svg]:shrink-0";
/** A row a reminder points at, tinted; otherwise a plain row. */
const reminderRow = (highlighted: boolean) =>
  `${row} ${highlighted ? "bg-pine-soft text-pine ring-2 ring-pine-border hover:bg-pine-soft-hover" : "text-ink hover:bg-sunken"}`;

/** Initials of the first and last name, uppercased in the UI locale (Turkish i → İ). */
function initials(name: string, email: string, locale: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const raw = parts.length ? parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "") : email[0] ?? "?";
  return raw.toLocaleUpperCase(locale);
}

/**
 * The account avatar in the top bar: a pill with the user's initials. Clicking it (or tapping, or
 * pressing Enter) opens a panel with the name and email, then a link to Settings (staff) or to
 * notification settings (students), then install, language, theme and sign-out. The daily sections live in the guide and
 * Admin in the top bar (AppShell). A click or tap anywhere outside the panel, or Escape, closes it.
 *
 * It now and then opens itself as a reminder (`useReminder`), with the row it's about highlighted: on
 * a phone browsing in a tab, install the app; in the installed app, while notification permission is
 * undecided, turn on notifications (the row asks for permission when tapped, as browsers require).
 * Closing the panel ends the reminder.
 */
export function UserMenu({
  name,
  email,
  isAdmin = false,
  settings = false,
  notificationsHref,
  vapidPublicKey = null,
}: {
  name: string;
  email: string;
  isAdmin?: boolean;
  /** Staff: link to Settings (notification settings are reachable from the inbox). */
  settings?: boolean;
  /** Link to personal notification settings (`/inbox/settings` or `/me/inbox/settings`). */
  notificationsHref?: "/inbox/settings" | "/me/inbox/settings";
  /** Web Push public key; without it the menu doesn't offer notifications. */
  vapidPublicKey?: string | null;
}) {
  const { t, locale } = useI18n();
  const path = useAppPath();
  const isCurrent = (href: string) => path === href || path.startsWith(`${href}/`);
  // Why the panel is open: the user opened it, or it opened itself as a reminder.
  const [openAs, setOpenAs] = useState<false | "menu" | ReminderKind>(false);
  const open = openAs !== false;
  const setOpen = (next: boolean) => setOpenAs(next && "menu");
  const [signingOut, setSigningOut] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const installMode = useInstallMode();
  const phone = useMediaQuery(COARSE_POINTER);
  useReminder("install", phone && installMode !== "none", () => setOpenAs((o) => o || "install"));
  const pushEligible = pushReminderEligible({
    runningAsApp: useRunningAsApp(),
    configured: vapidPublicKey !== null,
    permission: useNotificationPermission(),
  });
  useReminder("push", pushEligible, () => setOpenAs((o) => o || "push"));

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const displayName = name || email;

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls="user-menu"
        aria-label={t("nav.account", { name: displayName })}
        onClick={() => setOpen(!open)}
        className={`relative grid size-9 cursor-pointer place-items-center rounded-full text-[0.8125rem] font-bold tracking-[0.02em] transition-[background-color,color,box-shadow] ${
          open ? "bg-pine text-on-pine" : "bg-sunken text-ink-strong hover:bg-pine-soft hover:text-pine"
        }`}
      >
        <span aria-hidden>{initials(name, email, locale)}</span>
      </button>

      <div
        id="user-menu"
        className={`absolute end-0 top-full z-40 w-72 max-w-[calc(100vw-2rem)] origin-top-right mt-2 transition-[opacity,translate,scale,visibility] duration-150 ease-out motion-reduce:transition-none ${
          open ? "visible translate-y-0 scale-100 opacity-100" : "invisible -translate-y-1 scale-[0.98] opacity-0"
        }`}
      >
        <div className="rounded-[1rem] bg-surface p-1.5 shadow-[var(--shadow-lift)]">
          <div className="px-2.5 pt-2 pb-2.5">
            <p className="truncate text-sm font-semibold text-ink">{displayName}</p>
            {name && <p className="truncate text-sm text-mute">{email}</p>}
            {isAdmin && (
              <p className="mt-1.5 inline-flex rounded-full bg-sunken px-2 text-xs font-bold text-ink">
                {t("nav.roleAdmin")}
              </p>
            )}
          </div>

          {(settings || notificationsHref) && (
            <nav className="border-t border-line pt-1.5" aria-label={t("nav.more")}>
              {settings ? (
                <MenuLink
                  href="/settings"
                  icon={Settings}
                  label={t("nav.settings")}
                  current={isCurrent("/settings")}
                  onClick={() => setOpen(false)}
                />
              ) : (
                notificationsHref && (
                  <MenuLink
                    href={notificationsHref}
                    icon={Bell}
                    label={t("inbox.settingsLink")}
                    current={isCurrent(notificationsHref)}
                    onClick={() => setOpen(false)}
                  />
                )
              )}
            </nav>
          )}

          <div className="mt-1.5 border-t border-line pt-1.5">
            {vapidPublicKey && (
              <PushRow
                eligible={pushEligible}
                vapidPublicKey={vapidPublicKey}
                highlighted={openAs === "push"}
                onEnabled={() => setOpen(false)}
              />
            )}
            <InstallRow mode={installMode} highlighted={openAs === "install"} onPrompt={() => setOpen(false)} />
            <LanguageSwitcher variant="row" />
            <div className={`${row} py-1 text-ink`}>
              <Palette aria-hidden className="text-mute" />
              {t("theme.label")}
              <ThemePicker className="ms-auto" />
            </div>
            <button
              type="button"
              disabled={signingOut}
              onClick={async () => {
                setSigningOut(true);
                try {
                  const [endpoint] = await Promise.all([
                    unsubscribeCurrentDevice().catch(() => null),
                    syncAppBadge(0),
                  ]);
                  await signOut(endpoint ?? undefined);
                } finally {
                  setSigningOut(false);
                }
              }}
              className={`${row} group cursor-pointer text-ink hover:bg-danger-soft hover:text-danger disabled:opacity-50`}
            >
              <LogOut aria-hidden className="text-mute group-hover:text-danger" />
              {t("nav.signOut")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * "Install app": on Chromium it opens the browser's install dialog; on iOS, which has none, it
 * reveals how to add the app from the Share sheet. Hidden when running as the installed app or
 * when the browser can't install it. `highlighted` marks it as the reminder's target: tinted, with
 * a line on why to install (and the Share sheet steps on iOS) underneath.
 */
function InstallRow({
  mode,
  highlighted,
  onPrompt,
}: {
  mode: InstallMode;
  highlighted: boolean;
  onPrompt: () => void;
}) {
  const { t } = useI18n();
  // The user's own toggle of the iOS steps; until they tap, the steps show only during a reminder.
  const [showHint, setShowHint] = useState<boolean | null>(null);
  if (mode === "none") return null;
  const hintOpen = showHint ?? (highlighted && mode === "ios");

  return (
    <>
      <button
        type="button"
        aria-expanded={mode === "ios" ? hintOpen : undefined}
        aria-controls={mode === "ios" ? "install-hint" : undefined}
        onClick={() => {
          if (mode === "ios") return setShowHint(!hintOpen);
          onPrompt();
          void promptInstall();
        }}
        className={reminderRow(highlighted)}
      >
        <Download aria-hidden className={highlighted ? "" : "text-mute"} />
        {t("nav.installApp")}
      </button>
      {highlighted && <p className="pe-2.5 pt-1.5 ps-9 text-sm text-ink">{t("nav.installReminder")}</p>}
      {mode === "ios" && hintOpen && (
        <p id="install-hint" className="pe-2.5 pb-2 ps-9 text-sm text-mute">
          {t("nav.installHintIos")}
        </p>
      )}
    </>
  );
}

/**
 * "Turn on notifications": asks for notification permission and subscribes this device to push.
 * Shown while `eligible` (the installed app, permission not yet decided), and kept after a failed
 * save so its error shows. `highlighted` marks it as the reminder's target, with a line on why.
 */
function PushRow({
  eligible,
  vapidPublicKey,
  highlighted,
  onEnabled,
}: {
  eligible: boolean;
  vapidPublicKey: string;
  highlighted: boolean;
  onEnabled: () => void;
}) {
  const { t, locale } = useI18n();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  if (!eligible && !failed) return null;

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setFailed(false);
          startTransition(async () => {
            try {
              const result = await subscribeCurrentDevice(vapidPublicKey);
              if (result.status !== "subscribed") return;
              const res = await saveSubscriptionAction({ ...result.subscription, locale });
              if (res?.error) return setFailed(true);
              onEnabled();
            } catch {
              setFailed(true);
            }
          });
        }}
        className={`${reminderRow(highlighted)} cursor-pointer disabled:opacity-50`}
      >
        <Bell aria-hidden className={highlighted ? "" : "text-mute"} />
        {t("nav.enableNotifications")}
      </button>
      {highlighted && <p className="pe-2.5 pt-1.5 pb-1 ps-9 text-sm text-ink">{t("nav.notificationsReminder")}</p>}
      {failed && (
        <p role="alert" className="pe-2.5 pt-1.5 pb-1 ps-9 text-sm text-danger">
          {t("errors.generic")}
        </p>
      )}
    </>
  );
}

function MenuLink({
  href,
  icon: Icon,
  label,
  current,
  onClick,
}: {
  href: "/settings" | "/inbox/settings" | "/me/inbox/settings";
  icon: typeof Settings;
  label: string;
  current: boolean;
  onClick: () => void;
}) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      onClick={onClick}
      className={`${row} ${current ? "bg-sunken text-ink-strong" : "text-ink hover:bg-surface-hover"}`}
    >
      <Icon aria-hidden className={current ? "" : "text-mute"} />
      {label}
    </Link>
  );
}
