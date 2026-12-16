"use client";

import { Suspense, useMemo, useState } from "react";
import { Building2, Menu, Settings, ShieldCheck } from "lucide-react";
import { NavSlotLayoutProvider } from "@/components/nav-slot-layout";
import { Wordmark } from "@/components/shell-nav-parts";
import { RailLink } from "@/components/shell-rail";
import { SidebarLink } from "@/components/shell-sidebar";
import { TabBarFallback, TabBarTab } from "@/components/shell-tab-bar";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent } from "@/components/ui/drawer";
import { ScrollArea } from "@/components/ui/scroll-area";
import { BREAKPOINT, matchesMedia, storedBoolean, useMediaQuery, useStoredBoolean } from "@/lib/device";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import type { ShellNavItem, TabBarItem } from "@/lib/module-manifest";

const WIDE = BREAKPOINT.xl;
const collapsedStore = storedBoolean("unitakip.guide-collapsed");
const ICON_BUTTON =
  "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-mute transition-colors hover:bg-sunken hover:text-ink [&_svg]:size-5";

function buildSystemNavItems(path: string): ShellNavItem[] {
  const facilitiesCurrent = path === "/system" || path.startsWith("/system/facilities");
  const adminsCurrent = path === "/system/admins" || path.startsWith("/system/admins/");
  const settingsCurrent = path === "/settings" || path.startsWith("/settings/");
  return [
    {
      key: "facilities",
      href: "/system",
      label: "nav.facilities",
      icon: <Building2 />,
      current: facilitiesCurrent,
      count: null,
    },
    {
      key: "admins",
      href: "/system/admins",
      label: "nav.systemAdmins",
      icon: <ShieldCheck />,
      current: adminsCurrent,
      count: null,
    },
    {
      key: "settings",
      href: "/settings",
      label: "nav.settings",
      icon: <Settings />,
      current: settingsCurrent,
      count: null,
    },
  ];
}

/**
 * Minimal platform-only `/system` shell frame: Facilities, System admins, personal Settings, and
 * Account menu. No Modules, Roster, Notifications inbox, or Search palette.
 */
export function SystemShellFrame({
  account,
  children,
}: {
  account: React.ReactNode;
  children: React.ReactNode;
}) {
  const collapsed = useStoredBoolean(collapsedStore, false) ?? false;

  return (
    <div
      data-app-shell
      data-guide={collapsed ? "collapsed" : "expanded"}
      className="group/shell flex flex-1 flex-col"
    >
      <Suspense fallback={<TabBarFallback account={account} />}>
        <SystemChrome account={account} collapsed={collapsed} />
      </Suspense>

      <main className="flex min-w-0 flex-1 flex-col md:ps-[4.75rem] xl:group-data-[guide=expanded]/shell:ps-60 print:ps-0">
        <div className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 px-4 py-5 pb-24 sm:px-6 md:pb-6 lg:px-7 print:max-w-none print:p-0">
          {children}
        </div>
      </main>
    </div>
  );
}

function SystemChrome({ account, collapsed }: { account: React.ReactNode; collapsed: boolean }) {
  const { t } = useI18n();
  const path = useAppPath();
  const wide = useMediaQuery(WIDE);
  const mdUp = useMediaQuery(BREAKPOINT.md);
  const docked = wide && !collapsed;

  const [drawerAtPath, setDrawerAtPath] = useState<string | null>(null);
  const drawerOpen = drawerAtPath === path && !wide;

  const items = useMemo(() => buildSystemNavItems(path), [path]);

  const tabBar: TabBarItem[] = useMemo(
    () => [
      ...items.map((item) => ({
        key: item.key,
        href: item.href,
        label: item.label,
        current: item.current,
        dot: false,
        icon: item.icon!,
      })),
      {
        key: "account",
        href: null,
        label: "nav.account",
        coreIcon: "account",
        current: false,
        dot: false,
      },
    ],
    [items],
  );

  const toggleSidebar = () => {
    if (matchesMedia(WIDE)) collapsedStore.write(!collapsed);
    else setDrawerAtPath((prev) => (prev === path ? null : path));
  };

  const accountNode = (
    <span data-tour="account" className="inline-flex">
      {account}
    </span>
  );

  const sidebarBody = (withAccount: boolean) => (
    <ScrollArea className="flex-1" contentClassName="flex min-h-full flex-col px-3 pt-2 pb-3">
      <div className="flex flex-col gap-0.5">
        {items.map((item) => (
          <SidebarLink key={item.key} item={item} onNavigate={() => setDrawerAtPath(null)} />
        ))}
      </div>
      {withAccount && (
        <div className="mt-auto pt-4">
          <div className="flex items-center gap-1 rounded-[0.875rem] bg-sunken/70 p-1">
            <NavSlotLayoutProvider value="row">
              <div className="min-w-0 flex-1 [&>[data-tour]]:flex [&>[data-tour]]:w-full">
                {accountNode}
              </div>
            </NavSlotLayoutProvider>
          </div>
        </div>
      )}
    </ScrollArea>
  );

  return (
    <>
      {!mdUp && (
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-chrome/92 px-3 backdrop-blur-md sm:px-4">
          <Wordmark href="/system" />
          <span className="ms-auto text-xs font-semibold text-mute">{t("system.console")}</span>
        </header>
      )}

      {/* Icon rail (md..xl, or folded at xl) */}
      <nav
        aria-label={t("nav.main")}
        className="fixed start-0 top-0 bottom-0 z-20 hidden w-[4.75rem] flex-col bg-chrome md:flex xl:group-data-[guide=expanded]/shell:hidden"
      >
        <div className="flex h-14 shrink-0 items-center justify-center gap-1">
          {!docked && (
            <Button
              onClick={toggleSidebar}
              aria-expanded={wide ? !collapsed : drawerOpen}
              aria-label={t("nav.menu")}
              className={ICON_BUTTON}
            >
              <Menu aria-hidden />
            </Button>
          )}
        </div>
        <ScrollArea className="flex-1" contentClassName="flex min-h-full flex-col items-center gap-1 px-1.5 pt-1 pb-3">
          {items.map((item) => (
            <RailLink key={item.key} item={item} />
          ))}
          <div className="mt-auto flex flex-col items-center gap-1 pt-4">
            {mdUp && !docked && !drawerOpen && <div className="py-1">{accountNode}</div>}
          </div>
        </ScrollArea>
      </nav>

      {/* Docked sidebar (xl+, unless folded) */}
      <aside
        aria-label={t("nav.main")}
        className="fixed start-0 top-0 bottom-0 z-20 hidden w-60 flex-col bg-chrome xl:group-data-[guide=expanded]/shell:flex"
      >
        <div className="flex h-14 shrink-0 items-center gap-2 px-3">
          <Wordmark href="/system" />
          {docked && (
            <Button
              onClick={toggleSidebar}
              aria-expanded
              aria-label={t("nav.menu")}
              className={`${ICON_BUTTON} ms-auto`}
            >
              <Menu aria-hidden />
            </Button>
          )}
        </div>
        <p className="truncate px-4 pb-1 text-xs font-medium text-mute">{t("system.console")}</p>
        {sidebarBody(mdUp && docked)}
      </aside>

      {/* Drawer (md..xl) */}
      <Drawer side="start" open={drawerOpen} onOpenChange={(open) => setDrawerAtPath(open ? path : null)}>
        <DrawerBackdrop />
        <DrawerContent aria-label={t("nav.main")} className="max-w-60 !rounded-none">
          <div className="flex h-14 shrink-0 items-center gap-2 px-3">
            <DrawerClose aria-label={t("common.close")} className={ICON_BUTTON}>
              <Menu aria-hidden />
            </DrawerClose>
            <Wordmark href="/system" />
          </div>
          <p className="truncate px-4 pb-1 text-xs font-medium text-mute">{t("system.console")}</p>
          {sidebarBody(true)}
        </DrawerContent>
      </Drawer>

      {/* Phone floating tab bar (< md) */}
      {!mdUp && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <nav
            aria-label={t("nav.main")}
            className="pointer-events-auto mx-auto grid h-14 max-w-sm grid-cols-4 items-center gap-1 rounded-full bg-surface/95 p-1.5 shadow-[var(--shadow-lift)] backdrop-blur-md"
          >
            {tabBar.map((item) => (
              <TabBarTab key={item.key} item={item} account={accountNode} />
            ))}
          </nav>
        </div>
      )}
    </>
  );
}
