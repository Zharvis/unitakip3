import { render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { DutiesDrawer } from "./duties-drawer";

vi.mock("@/lib/i18n/client", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const screenIs = (wide: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: wide }));
afterEach(() => vi.unstubAllGlobals());

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <Button onClick={() => setOpen(true)}>Coverage</Button>
      {open && (
        <DutiesDrawer title="Coverage" subtitle="This week" headerActions={<Button aria-label="Pin" />} onClose={() => setOpen(false)}>
          <p>Kitchen: 2 of 3</p>
        </DutiesDrawer>
      )}
    </main>
  );
}

test.each<[string, boolean, string, (user: UserEvent) => Promise<void>]>([
  ["a wide screen", true, "right", (user) => user.keyboard("{Escape}")],
  ["a wide screen", true, "right", (user) => user.click(screen.getByRole("button", { name: "common.close" }))],
  ["a phone", false, "bottom", (user) => user.keyboard("{Escape}")],
  ["a phone", false, "bottom", (user) => user.click(screen.getByRole("button", { name: "common.close" }))],
])("on %s the drawer opens from its edge and closes with focus back on its opener (%#)", async (_, wide, side, close) => {
  screenIs(wide);
  const user = userEvent.setup();
  render(<Page />);
  const opener = screen.getByRole("button", { name: "Coverage" });

  await user.click(opener);
  const drawer = await screen.findByRole("dialog", { name: "Coverage" });
  expect(drawer.getAttribute("data-side")).toBe(side);
  expect(drawer.getAttribute("aria-modal")).toBe("true");
  expect(drawer.textContent).toContain("This week");
  expect(drawer.textContent).toContain("Kitchen: 2 of 3");
  // In <body>, outside the page: the print styles hide the app shell around a printable sheet.
  expect(drawer.closest("main")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Pin" })));

  await close(user);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});
