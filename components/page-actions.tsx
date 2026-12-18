"use client";

// Page actions (ADR 0016): what a page offers on a phone through the floating action button.
// A page registers each action while it is mounted (`usePageAction`, or `<PageActions>` from a
// server page); the AppShell's provider collects them and `FloatingActionButton` shows them. The
// page's own buttons for the same things hide below `md` (`max-md:hidden`, so nothing depends on
// a media query) and stay from `md` up, where there is no floating button.
import Link from "next/link";
import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Plus, SlidersHorizontal, X } from "lucide-react";
import { useAppPath, useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";

export type PageAction = {
  /** Unique on the page. */
  key: string;
  /** What the action is called: the label chip of the speed dial, or the lone button's accessible name. */
  label: string;
  icon: ReactNode;
  /** Lower first: the lowest `order` is the main action, nearest the + button. */
  order: number;
} & ({ href: string; run?: never } | { run: () => void | Promise<unknown>; href?: never });

type Registry = { register: (action: PageAction) => () => void };

const RegistryContext = createContext<Registry>({ register: () => () => {} });
const ActionsContext = createContext<readonly PageAction[]>([]);

/** Collects the page's actions for the floating button. The AppShell provides it. */
export function PageActionsProvider({ children }: { children: ReactNode }) {
  const [actions, setActions] = useState<readonly PageAction[]>([]);
  const registry = useMemo<Registry>(
    () => ({
      register: (action) => {
        setActions((list) => [...list.filter((a) => a.key !== action.key), action].toSorted((a, b) => a.order - b.order));
        // Another registration may have replaced this one by now: only remove our own.
        return () => setActions((list) => list.filter((a) => a !== action));
      },
    }),
    [],
  );
  return (
    <RegistryContext value={registry}>
      <ActionsContext value={actions}>{children}</ActionsContext>
    </RegistryContext>
  );
}

/**
 * Registers `action` while the caller is mounted; `null` registers nothing (an action that exists
 * only in some state). The registration follows the action's key, label, order and target; `run`
 * is read when the action is used, so it may close over fresh state without re-registering.
 */
export function usePageAction(action: PageAction | null) {
  const { register } = use(RegistryContext);
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  const key = action?.key;
  const label = action?.label;
  const order = action?.order;
  const href = action?.href;
  const hasRun = action?.run !== undefined;
  useEffect(() => {
    // The icon is read here, not a dependency: a fresh element each render must not re-register.
    const icon = latest.current?.icon;
    if (key === undefined || label === undefined || order === undefined) return;
    const base = { key, label, icon, order };
    return register(
      href !== undefined ? { ...base, href } : { ...base, run: hasRun ? () => latest.current?.run?.() : () => {} },
    );
  }, [register, key, label, order, href, hasRun]);
}

/** For a server page: registers each of `actions`, which follow a link. */
export function PageActions({ actions }: { actions: readonly (Omit<PageAction, "href" | "run"> & { href: string })[] }) {
  return actions.map((action) => <Registered key={action.key} action={action} />);
}

function Registered({ action }: { action: PageAction }) {
  usePageAction(action);
  return null;
}

/**
 * A page's filters: in place from `md` up; on a phone behind a "Filter" page action that opens
 * them in a dialog (`phone` shows something else there, for a page whose phone filter differs
 * from its desktop one). Applying a filter is the filters' own business: the dialog only holds
 * them and closes with Done.
 */
export function PageFilters({
  label,
  icon = <SlidersHorizontal />,
  order,
  phone,
  children,
}: {
  /** The action's name and the dialog's title. */
  label: string;
  icon?: ReactNode;
  order: number;
  phone?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  usePageAction({ key: "filter", label, icon, order, run: () => setOpen(true) });
  return (
    <>
      {/* One instance: while the dialog shows the children (open, on a phone), they are not also in place. */}
      {children && !(open && phone === undefined) && <div className="max-md:hidden">{children}</div>}
      {open && (
        <Dialog title={label} onClose={() => setOpen(false)} swipeToClose>
          <div className="flex flex-col gap-3">
            {phone ?? children}
            <div className="flex justify-end">
              <Button variant="primary" data-autofocus onClick={() => setOpen(false)}>
                {t("common.done")}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}

const BUTTON = "grid size-14 cursor-pointer place-items-center rounded-full bg-pine text-on-pine shadow-[var(--shadow-lift)] outline-none transition-transform focus-visible:ring-2 focus-visible:ring-pine/40 focus-visible:ring-offset-2 active:scale-95 [&_svg]:size-6";

/**
 * The phone's floating action button, just above the tab bar: nothing without page actions; the
 * main action itself when there is one; with more, a + that fans them out above it as a menu,
 * the main action nearest the +, over a light scrim. Going to another page closes the dial.
 */
export function FloatingActionButton() {
  const actions = use(ActionsContext);
  const path = useAppPath();
  if (actions.length === 0) return null;
  return (
    <>
      {/* Room below the page's content, so the button never covers its end: with the shell's
          bottom padding (6rem, the tab bar) it clears the button's top (9rem) by half a rem. */}
      <div data-fab-room aria-hidden className="h-[calc(3.5rem+env(safe-area-inset-bottom))] md:hidden print:hidden" />
      <div className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 md:hidden print:hidden">
        {actions.length === 1 ? <OnlyAction action={actions[0]} /> : <SpeedDial key={path} actions={actions} />}
      </div>
    </>
  );
}

function OnlyAction({ action }: { action: PageAction }) {
  if (action.href !== undefined) {
    return (
      <Link href={action.href} aria-label={action.label} className={BUTTON}>
        <Plus aria-hidden />
      </Link>
    );
  }
  return (
    <Button aria-label={action.label} className={BUTTON} onClick={() => void action.run()}>
      <Plus aria-hidden />
    </Button>
  );
}

const CHIP = "rounded-lg bg-surface px-2.5 py-1 text-sm font-semibold text-ink-strong shadow-[var(--shadow-lift)]";
// `!` beats the house MenuItem's `[&_svg]:size-4 [&_svg]:text-mute`, which also reaches this icon.
const ROUND = "grid size-11 place-items-center rounded-full bg-surface text-ink-strong shadow-[var(--shadow-lift)] ring-1 ring-line [&_svg]:size-5! [&_svg]:text-ink-strong!";

function SpeedDial({ actions }: { actions: readonly PageAction[] }) {
  const { t } = useI18n();
  // The chosen action waits for the menu to close: the menu hands focus back to its + as it
  // closes, and an action that opens a dialog must take focus after that, not race it.
  const chosen = useRef<PageAction | null>(null);
  const onOpenChange = (next: boolean) => {
    const action = chosen.current;
    if (next || !action) return;
    chosen.current = null;
    setTimeout(() => void action.run?.(), 0);
  };
  // Top to bottom, the main action last: it sits next to the + and the others fan out above it.
  const fanned = actions.toReversed();
  const item = (a: PageAction, i: number) => (
    <MenuItem
      key={a.key}
      value={a.key}
      render={a.href !== undefined ? <Link href={a.href} /> : undefined}
      onSelect={a.href !== undefined ? undefined : () => void (chosen.current = a)}
      style={{ transitionDelay: `${(fanned.length - 1 - i) * 35}ms` }}
      className="flex w-full cursor-pointer items-center justify-end gap-3 rounded-none bg-transparent p-0 outline-none transition-[opacity,translate] duration-150 data-starting-style:translate-y-2 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none data-highlighted:bg-transparent data-highlighted:[&>span:last-child]:ring-2 data-highlighted:[&>span:last-child]:ring-pine/50"
    >
      <span className={CHIP}>{a.label}</span>
      <span aria-hidden className="grid w-14 place-items-center">
        <span className={ROUND}>{a.icon}</span>
      </span>
    </MenuItem>
  );
  return (
    <Menu onOpenChange={onOpenChange}>
      <MenuTrigger aria-label={t("pageActions.label")} className={`${BUTTON} peer group`}>
        <span className="grid transition-transform duration-200 group-data-open:rotate-90 motion-reduce:transition-none">
          <Plus aria-hidden className="group-data-open:hidden" />
          <X aria-hidden className="hidden group-data-open:block" />
        </span>
      </MenuTrigger>
      <div aria-hidden className="fixed inset-0 -z-10 hidden bg-black/15 backdrop-blur-[1px] peer-data-open:block" />
      <MenuContent
        side="top"
        align="end"
        sideOffset={12}
        // The house menu panel, undone: the items are the buttons, not a panel's rows.
        className="flex min-w-0 flex-col items-end gap-3 overflow-visible! border-0! bg-transparent! p-0! shadow-none!"
      >
        {fanned.map(item)}
      </MenuContent>
    </Menu>
  );
}
