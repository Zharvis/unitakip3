"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Bell, ChevronsUpDown, Download, LogOut, Palette, Settings, UserCog } from "lucide-react";
import { callAction } from "@/lib/call-action";
import type { Message } from "@/lib/i18n/core";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { signOut } from "@/app/[lang]/login/actions";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { ADMINISTRATION_HREF } from "@/lib/module-manifest";
import { useNavSlotLayout } from "@/components/nav-slot-layout";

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
 * The account avatar: a pill with the user's initials; at the bottom of the sidebar, a full-width row
 * with the avatar and the name. Clicking it (or tapping, or
 * pressing Enter) opens a popover with the name and email, then a link to Settings (everyone) and to Administration (staff), then install, language, theme and sign-out, and quiet Privacy and Terms links at its foot. The daily sections live in the
 * Navigation (AppShell). A press anywhere outside the panel, focus leaving it, or Escape closes it.
 *
 * It now and then opens itself as a reminder (`useReminder`), with the row it's about highlighted: on
 * a phone browsing in a tab, install the app; in the installed app, while notification permission is
 * undecided, turn on notifications (the row asks for permission when tapped, as browsers require).
 * Closing the panel ends the reminder.
 */
export function UserMenu({
  name,
  email,
  facilityName = null,
  isAdmin = false,
  isSystemAdmin = false,
  administration = false,
  vapidPublicKey = null,
}: {
  name: string;
  email: string;
  facilityName?: string | null;
  isAdmin?: boolean;
  isSystemAdmin?: boolean;
  /** Staff: link to Administration. */
  administration?: boolean;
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
  const [signingOut, startSignOut] = useTransition();
  const [signOutError, setSignOutError] = useState<Message | null>(null);
  const installMode = useInstallMode();
  const phone = useMediaQuery(COARSE_POINTER);
  useReminder("install", phone && installMode !== "none", () => setOpenAs((o) => o || "install"));
  const pushEligible = pushReminderEligible({
    runningAsApp: useRunningAsApp(),
    configured: vapidPublicKey !== null,
    permission: useNotificationPermission(),
  });
  useReminder("push", pushEligible, () => setOpenAs((o) => o || "push"));

  const displayName = name || email;
  // At the bottom of the sidebar the trigger is a full-width row: the avatar, then the name.
  const asRow = useNavSlotLayout() === "row";
  const avatar = (
    <Avatar className="text-[0.8125rem] font-bold transition-[background-color,color,box-shadow] group-data-closed:bg-sunken group-data-closed:text-ink-strong group-data-closed:group-hover:bg-pine-soft group-data-closed:group-hover:text-pine group-data-open:bg-pine group-data-open:text-on-pine">
      <AvatarFallback aria-hidden>{initials(name, email, locale)}</AvatarFallback>
    </Avatar>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {asRow ? (
        <PopoverTrigger
          aria-label={t("nav.account", { name: displayName })}
          className="group flex h-12 w-full min-w-0 cursor-pointer items-center gap-3 rounded-[0.625rem] px-1.5 text-start transition-colors hover:bg-sunken data-open:bg-sunken"
        >
          {avatar}
          {/* Up to two lines, wrapping a long name or e-mail address, so it rarely needs cutting off beside the bell. */}
          <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-tight font-semibold break-words text-ink">{displayName}</span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-mute" />
        </PopoverTrigger>
      ) : (
        <PopoverTrigger aria-label={t("nav.account", { name: displayName })} className="group cursor-pointer rounded-full">
          {avatar}
        </PopoverTrigger>
      )}

      {/* A reminder opens the panel on its own, and must not pull focus out of what the user is doing. */}
      <PopoverContent
        side={asRow ? "top" : "bottom"}
        align={asRow ? "start" : "end"}
        sideOffset={8}
        collisionPadding={16}
        initialFocus={openAs === "menu" ? "auto" : "none"}
        className="max-h-(--available-height) w-72 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain !rounded-[1rem] border-0 !p-1.5 !transition-[opacity,translate,scale] !duration-150 ease-out data-starting-style:scale-[0.98] data-ending-style:-translate-y-1 data-ending-style:scale-[0.98] motion-reduce:!transition-none"
      >
        <div className="px-2.5 pt-2 pb-2.5">
          <PopoverTitle render={<p />} className="truncate text-sm font-semibold text-ink">
            {displayName}
          </PopoverTitle>
          {name && <p className="truncate text-sm text-mute">{email}</p>}
          {facilityName && <p className="mt-1 truncate text-xs font-medium text-mute">{facilityName}</p>}
          {(isAdmin || isSystemAdmin) && (
            <p className="mt-1.5 inline-flex rounded-full bg-sunken px-2 text-xs font-bold text-ink">
              {t(isSystemAdmin ? "roles.system_admin" : "nav.roleAdmin")}
            </p>
          )}
        </div>

        <nav className="border-t border-line pt-1.5" aria-label={t("nav.more")}>
          <MenuLink
            href="/settings"
            icon={UserCog}
            label={t("nav.settings")}
            current={isCurrent("/settings")}
            onClick={() => setOpen(false)}
          />
          {administration && (
            <MenuLink
              href={ADMINISTRATION_HREF}
              icon={Settings}
              label={t("nav.administration")}
              current={isCurrent(ADMINISTRATION_HREF)}
              onClick={() => setOpen(false)}
            />
          )}
        </nav>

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
          <Button
            disabled={signingOut}
            onClick={() => {
              setSignOutError(null);
              startSignOut(async () => {
                const [endpoint] = await Promise.all([
                  unsubscribeCurrentDevice().catch(() => null),
                  syncAppBadge(0),
                ]);
                const res = await callAction(() => signOut(endpoint ?? undefined));
                if (res?.error) setSignOutError(res.error);
              });
            }}
            className={`${row} group cursor-pointer text-ink hover:bg-danger-soft hover:text-danger data-disabled:opacity-50`}
          >
            <LogOut aria-hidden className="text-mute group-hover:text-danger" />
            {t("nav.signOut")}
          </Button>
          {signOutError && (
            <p role="alert" className="px-2.5 pt-1.5 pb-1 text-sm text-danger">
              {t.message(signOutError)}
            </p>
          )}
        </div>

        <div className="mt-1.5 flex gap-3 border-t border-line px-2.5 pt-2 pb-1 text-xs font-semibold text-faint">
          {(["privacy", "terms"] as const).map((page) => (
            <Link
              key={page}
              href={`/${page}`}
              onClick={() => setOpen(false)}
              className="rounded-sm transition-colors hover:text-mute focus-visible:outline-2 focus-visible:outline-pine"
            >
              {t(`legal.footer.${page}`)}
            </Link>
          ))}
        </div>
      </PopoverContent>
    </Popover>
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
      <Button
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
      </Button>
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
      <Button
        disabled={pending}
        onClick={() => {
          setFailed(false);
          startTransition(async () => {
            try {
              const result = await subscribeCurrentDevice(vapidPublicKey);
              if (result.status !== "subscribed") return;
              const res = await callAction(() => saveSubscriptionAction({ ...result.subscription, locale }));
              if (res?.error) return setFailed(true);
              onEnabled();
            } catch {
              setFailed(true);
            }
          });
        }}
        className={`${reminderRow(highlighted)} cursor-pointer data-disabled:opacity-50`}
      >
        <Bell aria-hidden className={highlighted ? "" : "text-mute"} />
        {t("nav.enableNotifications")}
      </Button>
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
  href: typeof ADMINISTRATION_HREF | "/settings";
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
