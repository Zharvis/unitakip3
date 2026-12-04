import { describe, expect, it, vi } from "vitest";
import { syncAppBadge } from "@/lib/push-client";

describe("syncAppBadge", () => {
  it("sets the OS app badge when unread count is positive", async () => {
    const setAppBadge = vi.fn(async () => {});
    const clearAppBadge = vi.fn(async () => {});

    await syncAppBadge(3, { setAppBadge, clearAppBadge });

    expect(setAppBadge).toHaveBeenCalledWith(3);
    expect(clearAppBadge).not.toHaveBeenCalled();
  });

  it("clears the OS app badge when unread count is zero or negative", async () => {
    const setAppBadge = vi.fn(async () => {});
    const clearAppBadge = vi.fn(async () => {});

    await syncAppBadge(0, { setAppBadge, clearAppBadge });
    await syncAppBadge(-2, { setAppBadge, clearAppBadge });

    expect(clearAppBadge).toHaveBeenCalledTimes(2);
    expect(setAppBadge).not.toHaveBeenCalled();
  });

  it("fails silently when the Badging API is unavailable or rejects", async () => {
    await expect(syncAppBadge(5, null)).resolves.toBeUndefined();
    await expect(syncAppBadge(5, {})).resolves.toBeUndefined();
    await expect(
      syncAppBadge(5, {
        setAppBadge: vi.fn(async () => {
          throw new DOMException("Not allowed", "NotAllowedError");
        }),
      }),
    ).resolves.toBeUndefined();
    await expect(
      syncAppBadge(0, {
        clearAppBadge: vi.fn(async () => {
          throw new Error("Unsupported");
        }),
      }),
    ).resolves.toBeUndefined();
  });
});
