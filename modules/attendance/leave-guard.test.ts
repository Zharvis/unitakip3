import { describe, expect, test, vi } from "vitest";
import {
  guardUntitledLeave,
  type BeforeUnloadEventLike,
  type ClickEventLike,
  type LeaveGuardDocument,
  type LeaveGuardWindow,
} from "./leave-guard";

function fakeEnv(currentHref = "http://localhost:3000/en/attendance/42") {
  const url = new URL(currentHref);
  let beforeUnload: ((e: BeforeUnloadEventLike) => void) | null = null;
  let clickHandler: ((e: ClickEventLike) => void) | null = null;
  let clickCapture: boolean | undefined;

  const win: LeaveGuardWindow = {
    location: { href: url.href, origin: url.origin, pathname: url.pathname, search: url.search },
    addEventListener: (_type, fn) => {
      beforeUnload = fn;
    },
    removeEventListener: (_type, fn) => {
      if (beforeUnload === fn) beforeUnload = null;
    },
  };

  const doc: LeaveGuardDocument = {
    addEventListener: (_type, fn, capture) => {
      clickHandler = fn;
      clickCapture = capture;
    },
    removeEventListener: (_type, fn) => {
      if (clickHandler === fn) clickHandler = null;
    },
  };

  const fireBeforeUnload = () => {
    const event: BeforeUnloadEventLike = {
      returnValue: undefined,
      preventDefault: vi.fn(),
    };
    beforeUnload?.(event);
    return event;
  };

  const fireClick = (
    anchor: { href: string; target?: string; hasDownload?: boolean } | null,
    overrides: Partial<Omit<ClickEventLike, "target" | "preventDefault" | "stopPropagation">> = {},
  ) => {
    const el = anchor
      ? {
          getAttribute: (name: string) => {
            if (name === "href") return anchor.href;
            if (name === "target") return anchor.target ?? null;
            return null;
          },
          hasAttribute: (name: string) => name === "download" && Boolean(anchor.hasDownload),
        }
      : null;
    const event: ClickEventLike = {
      defaultPrevented: false,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: { closest: () => el },
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      ...overrides,
    };
    clickHandler?.(event);
    return event;
  };

  return { win, doc, fireBeforeUnload, fireClick, getClickCapture: () => clickCapture };
}

describe("guardUntitledLeave", () => {
  test("prevents tab close/reload via beforeunload and removes listener on cleanup", () => {
    const env = fakeEnv();
    const stop = guardUntitledLeave(env.win, env.doc, vi.fn());

    const first = env.fireBeforeUnload();
    expect(first.preventDefault).toHaveBeenCalledTimes(1);
    expect(first.returnValue).toBe("");

    stop();
    const after = env.fireBeforeUnload();
    expect(after.preventDefault).not.toHaveBeenCalled();
  });

  test("intercepts primary clicks on same-origin links to another route in capture phase", () => {
    const env = fakeEnv();
    const onLeave = vi.fn();
    guardUntitledLeave(env.win, env.doc, onLeave);

    expect(env.getClickCapture()).toBe(true);
    const event = env.fireClick({ href: "/en/attendance?page=2" });

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onLeave).toHaveBeenCalledWith("/en/attendance?page=2");
  });

  test("ignores modifier clicks, non-primary buttons, new-tab/download links, external links, and same-page hashes", () => {
    const env = fakeEnv("http://localhost:3000/en/attendance/42");
    const onLeave = vi.fn();
    guardUntitledLeave(env.win, env.doc, onLeave);

    const cases = [
      env.fireClick(null),
      env.fireClick({ href: "/en/attendance" }, { button: 1 }),
      env.fireClick({ href: "/en/attendance" }, { metaKey: true }),
      env.fireClick({ href: "/en/attendance" }, { ctrlKey: true }),
      env.fireClick({ href: "/en/attendance" }, { shiftKey: true }),
      env.fireClick({ href: "/en/attendance" }, { altKey: true }),
      env.fireClick({ href: "/en/attendance" }, { defaultPrevented: true }),
      env.fireClick({ href: "/en/attendance", target: "_blank" }),
      env.fireClick({ href: "/en/attendance", hasDownload: true }),
      env.fireClick({ href: "https://example.com/other" }),
      env.fireClick({ href: "#top" }),
      env.fireClick({ href: "/en/attendance/42" }),
    ];

    for (const ev of cases) {
      expect(ev.preventDefault).not.toHaveBeenCalled();
    }
    expect(onLeave).not.toHaveBeenCalled();
  });

  test("stops intercepting clicks after cleanup", () => {
    const env = fakeEnv();
    const onLeave = vi.fn();
    const stop = guardUntitledLeave(env.win, env.doc, onLeave);
    stop();

    const event = env.fireClick({ href: "/en/attendance" });
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
  });
});
