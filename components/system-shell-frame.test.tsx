import { render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { SystemShellFrame } from "@/components/system-shell-frame";

const state = vi.hoisted(() => ({ path: "/system", md: true, xl: true }));

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => state.path };
});
vi.mock("@/lib/device", async (original) => {
  const device = await original<typeof import("@/lib/device")>();
  const matches = (query: string) => (query === device.BREAKPOINT.xl ? state.xl : state.md);
  return {
    ...device,
    matchesMedia: matches,
    useMediaQuery: matches,
    storedBoolean: () => ({ write: vi.fn() }),
    useStoredBoolean: () => false,
  };
});

describe("SystemShellFrame", () => {
  test.each([
    { path: "/system", currentLabel: "Facilities" },
    { path: "/system/facilities/k9x2m8", currentLabel: "Facilities" },
    { path: "/system/admins", currentLabel: "System admins" },
    { path: "/settings", currentLabel: "Settings" },
  ])("shows only Facilities, System admins, and Settings on $path (no Modules, Roster, Inbox, or Search)", ({ path, currentLabel }) => {
    state.path = path;
    state.md = true;
    state.xl = true;

    render(
      <SystemShellFrame account={<button type="button">Account</button>}>
        <div>Console body</div>
      </SystemShellFrame>,
    );

    const aside = screen.getByRole("complementary", { name: "Sections" });
    const links = within(aside).getAllByRole("link");
    // Wordmark (/system) + 3 navigation links
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/system",
      "/system",
      "/system/admins",
      "/settings",
    ]);

    const navLinks = links.slice(1);
    expect(navLinks.map((l) => l.textContent?.trim())).toEqual([
      "Facilities",
      "System admins",
      "Settings",
    ]);

    for (const link of navLinks) {
      const expectedCurrent = link.textContent?.trim() === currentLabel ? "page" : null;
      expect(link.getAttribute("aria-current")).toBe(expectedCurrent);
    }

    expect(screen.queryByText(/Roster|Administration|Inbox|Schedules|Attendance|Duties|Search/i)).toBeNull();
  });
});
