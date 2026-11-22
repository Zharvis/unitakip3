"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Download, History, LogOut, MapPin, Palette, Settings, ShieldCheck } from "lucide-react";
import { locales } from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/client";
import { signOut } from "@/app/[lang]/login/actions";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemePicker } from "@/components/theme-picker";
import { promptInstall, useInstallMode } from "@/lib/install-prompt";

const LINKS = [
  { href: "/locations", label: "nav.locations", icon: MapPin },
  { href: "/history", label: "nav.history", icon: History },
  { href: "/settings", label: "nav.settings", icon: Settings },
] as const;

/** Close delay after the pointer leaves, so a diagonal move toward the menu doesn't drop it. */
const LEAVE_DELAY = 180;

const row =
  "flex w-full items-center gap-2.5 rounded-[0.625rem] px-2.5 py-2 text-sm font-semibold transition-colors [&_svg]:size-4 [&_svg]:shrink-0";

/** Initials of the first and last name, uppercased in the UI locale (Turkish i → İ). */
function initials(name: string, email: string, locale: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const raw = parts.length ? parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "") : email[0] ?? "?";
  return raw.toLocaleUpperCase(locale);
}

/**
 * The account avatar in the top bar: a pill with the user's initials. Hovering (or tapping, or
 * pressing Enter) opens a panel with the email, the secondary sections, language, theme and sign-out.
 * Student accounts (`sections={false}`) get only their name, email, language, theme and sign-out.
 */
export function UserMenu({
  name,
  email,
  isAdmin = false,
  pending = 0,
  sections = true,
}: {
  name: string;
  email: string;
  isAdmin?: boolean;
  pending?: number;
  /** The staff-only sections (Locations, History, Settings, Admin). */
  sections?: boolean;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const leaveTimer = useRef<number | undefined>(undefined);

  const raw = usePathname();
  const first = raw.split("/")[1];
  const path = locales.includes(first) ? raw.slice(first.length + 1) || "/" : raw;
  const isCurrent = (href: string) => path === href || path.startsWith(`${href}/`);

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

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  // Set when hover opened the menu, so the click that usually follows the hover keeps it open
  // instead of toggling it shut again.
  const openedByHover = useRef(false);
  const hoverOpen = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(leaveTimer.current);
    if (!open) openedByHover.current = true;
    setOpen(true);
  };
  const hoverClose = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    leaveTimer.current = window.setTimeout(() => {
      // The native language list opens outside the page; keep the menu while it's in use.
      if (document.activeElement instanceof HTMLSelectElement && root.current?.contains(document.activeElement)) return;
      setOpen(false);
    }, LEAVE_DELAY);
  };

  const displayName = name || email;
  const pendingLabel = pending ? t("nav.pendingUsers", { count: pending }) : undefined;

  return (
    <div
      ref={root}
      className="relative"
      onPointerEnter={hoverOpen}
      onPointerLeave={hoverClose}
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
        title={pendingLabel}
        onClick={() => {
          if (openedByHover.current) {
            openedByHover.current = false;
            setOpen(true);
          } else setOpen((o) => !o);
        }}
        className={`relative grid size-9 place-items-center rounded-full text-[0.8125rem] font-bold tracking-[0.02em] transition-[background-color,color,box-shadow] ${
          open ? "bg-pine text-on-pine" : "bg-pine-soft text-pine hover:shadow-[var(--shadow-card)]"
        }`}
      >
        <span aria-hidden>{initials(name, email, locale)}</span>
        {isAdmin && !!pending && (
          <span aria-hidden className="absolute -end-0.5 -top-0.5 size-3 rounded-full bg-warn ring-2 ring-surface" />
        )}
      </button>

      {/* pt-2 instead of a margin keeps the hover area continuous between avatar and panel. */}
      <div
        id="user-menu"
        className={`absolute end-0 top-full z-40 w-72 max-w-[calc(100vw-2rem)] origin-top-right pt-2 transition-[opacity,translate,scale,visibility] duration-150 ease-out motion-reduce:transition-none ${
          open ? "visible translate-y-0 scale-100 opacity-100" : "invisible -translate-y-1 scale-[0.98] opacity-0"
        }`}
      >
        <div className="rounded-[1rem] bg-surface p-1.5 shadow-[var(--shadow-lift)]">
          <div className="px-2.5 pt-2 pb-2.5">
            <p className="truncate text-sm font-semibold text-ink">{displayName}</p>
            {name && <p className="truncate text-sm text-mute">{email}</p>}
            {isAdmin && (
              <p className="mt-1.5 inline-flex rounded-full bg-pine-soft px-2 text-xs font-bold text-pine">
                {t("nav.roleAdmin")}
              </p>
            )}
          </div>

          {sections && (
            <nav className="border-t border-line pt-1.5" aria-label={t("nav.more")}>
              {LINKS.map((l) => {
                const current = isCurrent(l.href);
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`${row} ${current ? "bg-pine-soft text-pine" : "text-ink hover:bg-sunken"}`}
                  >
                    <l.icon aria-hidden className={current ? "" : "text-mute"} />
                    {t(l.label)}
                  </Link>
                );
              })}
              {isAdmin && (
                <Link
                  href="/admin"
                  aria-current={isCurrent("/admin") ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={`${row} ${isCurrent("/admin") ? "bg-pine-soft text-pine" : "text-ink hover:bg-sunken"}`}
                >
                  <ShieldCheck aria-hidden className={isCurrent("/admin") ? "" : "text-mute"} />
                  {t("nav.admin")}
                  {!!pending && (
                    <span
                      className="ms-auto rounded-full bg-warn-soft px-1.5 text-xs font-bold text-warn"
                      title={pendingLabel}
                    >
                      {pending}
                      <span className="sr-only"> · {pendingLabel}</span>
                    </span>
                  )}
                </Link>
              )}
            </nav>
          )}

          <div className="mt-1.5 border-t border-line pt-1.5">
            <InstallRow onPrompt={() => setOpen(false)} />
            <LanguageSwitcher variant="row" />
            <div className={`${row} py-1 text-ink`}>
              <Palette aria-hidden className="text-mute" />
              {t("theme.label")}
              <ThemePicker className="ms-auto" />
            </div>
            <form action={signOut}>
              <button type="submit" className={`${row} group text-ink hover:bg-danger-soft hover:text-danger`}>
                <LogOut aria-hidden className="text-mute group-hover:text-danger" />
                {t("nav.signOut")}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * "Install app": on Chromium it opens the browser's install dialog; on iOS, which has none, it
 * reveals how to add the app from the Share sheet. Hidden when running as the installed app or
 * when the browser can't install it.
 */
function InstallRow({ onPrompt }: { onPrompt: () => void }) {
  const { t } = useI18n();
  const mode = useInstallMode();
  const [showHint, setShowHint] = useState(false);
  if (mode === "none") return null;

  return (
    <>
      <button
        type="button"
        aria-expanded={mode === "ios" ? showHint : undefined}
        aria-controls={mode === "ios" ? "install-hint" : undefined}
        onClick={() => {
          if (mode === "ios") return setShowHint((s) => !s);
          onPrompt();
          void promptInstall();
        }}
        className={`${row} text-ink hover:bg-sunken`}
      >
        <Download aria-hidden className="text-mute" />
        {t("nav.installApp")}
      </button>
      {mode === "ios" && showHint && (
        <p id="install-hint" className="pe-2.5 pb-2 ps-9 text-sm text-mute">
          {t("nav.installHintIos")}
        </p>
      )}
    </>
  );
}
