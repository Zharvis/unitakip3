// Guards against leaving a page with unsaved or unfinished state: prompts on browser unload/reload
// via `beforeunload`, and intercepts same-origin in-app link clicks so the UI can show a
// confirmation dialog before discarding or leaving.

export type BeforeUnloadEventLike = {
  returnValue: unknown;
  preventDefault(): void;
};

type AnchorLike = {
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
};

type ClickTargetLike = {
  closest?: (selector: string) => AnchorLike | null;
  parentElement?: { closest?: (selector: string) => AnchorLike | null } | null;
};

export type ClickEventLike = {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: ClickTargetLike | EventTarget | null;
  preventDefault(): void;
  stopPropagation(): void;
};

export type LeaveGuardWindow = {
  location: Pick<Location, "href" | "origin" | "pathname" | "search">;
  addEventListener: (type: "beforeunload", listener: (event: BeforeUnloadEventLike) => void) => void;
  removeEventListener: (type: "beforeunload", listener: (event: BeforeUnloadEventLike) => void) => void;
};

export type LeaveGuardDocument = {
  addEventListener: (type: "click", listener: (event: ClickEventLike) => void, capture?: boolean) => void;
  removeEventListener: (type: "click", listener: (event: ClickEventLike) => void, capture?: boolean) => void;
};

/**
 * Attaches `beforeunload` and capture-phase same-origin link click guards while unsaved or
 * unfinished client state exists. Returns a cleanup function that detaches both listeners.
 */
export function guardUnsavedLeave(
  win: LeaveGuardWindow,
  doc: LeaveGuardDocument,
  onAttemptLeave: (href: string) => void,
): () => void {
  const onBeforeUnload = (event: BeforeUnloadEventLike) => {
    event.preventDefault();
    event.returnValue = "";
  };

  const onClick = (event: ClickEventLike) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target as ClickTargetLike | null;
    const anchor = target?.closest?.("a[href]") ?? target?.parentElement?.closest?.("a[href]");
    if (!anchor) return;

    const rawHref = anchor.getAttribute("href");
    if (!rawHref) return;
    const anchorTarget = anchor.getAttribute("target");
    if (anchorTarget && anchorTarget !== "_self") return;
    if (anchor.hasAttribute("download")) return;

    let url: URL;
    try {
      url = new URL(rawHref, win.location.href);
    } catch {
      return;
    }
    if (url.origin !== win.location.origin) return;
    if (url.pathname === win.location.pathname && url.search === win.location.search) return;

    event.preventDefault();
    event.stopPropagation();
    onAttemptLeave(`${url.pathname}${url.search}${url.hash}`);
  };

  win.addEventListener("beforeunload", onBeforeUnload);
  doc.addEventListener("click", onClick, true);
  return () => {
    win.removeEventListener("beforeunload", onBeforeUnload);
    doc.removeEventListener("click", onClick, true);
  };
}

/** Backwards-compatible alias for guarding an open Roll call while no title is selected. */
export const guardUntitledLeave = guardUnsavedLeave;
