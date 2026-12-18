import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { expect, test, vi } from "vitest";
import { DialogButton } from "@/components/dialog-button";
import { FloatingActionButton, PageActions, PageActionsProvider, PageFilters, usePageAction } from "@/components/page-actions";

const layout = vi.hoisted(() => ({ path: "/students" }));

vi.mock("next/link", () => ({
  default: ({ href, ...props }: React.ComponentProps<"a">) => <a href={href} {...props} />,
}));
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n(), useAppPath: () => layout.path };
});

const icon = <Plus />;
type User = ReturnType<typeof userEvent.setup>;
const onRunOnce = vi.fn();

/** A page that offers `run` actions by label, in order. */
function Page({ labels, onRun }: { labels: string[]; onRun: (label: string) => void }) {
  return labels.map((label, order) => <One key={label} label={label} order={order} onRun={onRun} />);
}
function One({ label, order, onRun }: { label: string; order: number; onRun: (label: string) => void }) {
  usePageAction({ key: label, label, icon, order, run: () => onRun(label) });
  return null;
}

function setup(children: React.ReactNode) {
  const view = render(
    <PageActionsProvider>
      {children}
      <FloatingActionButton />
    </PageActionsProvider>,
  );
  return { user: userEvent.setup(), ...view };
}

test("a page without actions has no floating button, and keeps no room for one", () => {
  const { container } = setup(<p>Nothing to do here</p>);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  expect(container.querySelector("[data-fab-room]")).toBeNull();
});

test("with a floating button the page leaves room for it below its content, on a phone only", async () => {
  const { container } = setup(<PageActions actions={[{ key: "x", label: "Add one-off entry", icon, order: 0, href: "/x" }]} />);
  await screen.findByRole("link", { name: "Add one-off entry" });
  const room = container.querySelector("[data-fab-room]");
  expect(room?.getAttribute("aria-hidden")).toBe("true");
  expect(room?.className).toContain("md:hidden");
});

test.each([
  {
    what: "one action is the button itself: named after the action, it runs on a press",
    ui: <Page labels={["Search students"]} onRun={onRunOnce} />,
    press: async (user: User) => {
      await user.click(await screen.findByRole("button", { name: "Search students" }));
      expect(onRunOnce).toHaveBeenCalledWith("Search students");
    },
  },
  {
    what: "one action that follows a link is a link",
    ui: <PageActions actions={[{ key: "x", label: "Add one-off entry", icon, order: 0, href: "/exceptions?add=1" }]} />,
    press: async () => {
      expect((await screen.findByRole("link", { name: "Add one-off entry" })).getAttribute("href")).toBe("/exceptions?add=1");
    },
  },
])("$what", async ({ ui, press }) => {
  const { user } = setup(ui);
  await press(user);
});

test("an action runs only once the speed dial has closed", async () => {
  const menuOpenWhenRun: boolean[] = [];
  const { user } = setup(<Page labels={["Main", "Other"]} onRun={() => menuOpenWhenRun.push(screen.queryByRole("menuitem") !== null)} />);
  await user.click(await screen.findByRole("button", { name: "Actions" }));
  await user.click(await screen.findByRole("menuitem", { name: "Main" }));
  await waitFor(() => expect(menuOpenWhenRun).toHaveLength(1));
  expect(menuOpenWhenRun).toEqual([false]);
});

test("an action that opens a dialog gets the focus, and closing it returns focus to the +", async () => {
  const { user } = setup(
    <>
      <Page labels={["Other"]} onRun={() => {}} />
      <DialogButton label="Add several" title="Add several students" pageAction={{ key: "bulk", icon, order: -1 }}>
        <button type="button" data-autofocus>
          In the dialog
        </button>
      </DialogButton>
    </>,
  );
  const trigger = await screen.findByRole("button", { name: "Actions" });
  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: "Add several" }));
  const dialog = await screen.findByRole("dialog", { name: "Add several students" });
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

test("several actions sit behind a + that opens a speed dial, the main action nearest it, and an action closes it", async () => {
  const onRun = vi.fn();
  const { user } = setup(
    <>
      <Page labels={["Main", "Second", "Third"]} onRun={onRun} />
      <PageActions actions={[{ key: "go", label: "Go", icon, order: 3, href: "/archive" }]} />
    </>,
  );
  const trigger = await screen.findByRole("button", { name: "Actions" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await user.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");

  // Top to bottom: the least important first, the main action last, next to the +.
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual(["Go", "Third", "Second", "Main"]);
  expect(items[0].getAttribute("href")).toBe("/archive");

  await user.click(items[3]);
  expect(onRun).toHaveBeenCalledWith("Main");
  await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

test("Escape closes the speed dial without running anything", async () => {
  const onRun = vi.fn();
  const { user } = setup(<Page labels={["A", "B"]} onRun={onRun} />);
  await user.click(await screen.findByRole("button", { name: "Actions" }));
  await screen.findAllByRole("menuitem");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  expect(onRun).not.toHaveBeenCalled();
});

test("an action that exists only in some state comes and goes with it, and uses the latest closure", async () => {
  const seen: number[] = [];
  function Stateful() {
    const [n, setN] = useState(0);
    usePageAction({ key: "always", label: "Count up", icon: <Search />, order: 1, run: () => setN((c) => c + 1) });
    usePageAction(n > 0 ? { key: "later", label: `Seen ${n}`, icon, order: 0, run: () => void seen.push(n) } : null);
    return null;
  }
  const { user } = setup(<Stateful />);
  // Only one action to begin with: it is the button.
  await user.click(await screen.findByRole("button", { name: "Count up" }));
  await user.click(await screen.findByRole("button", { name: "Actions" }));
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual(["Count up", "Seen 1"]);
  await user.click(items[1]);
  expect(seen).toEqual([1]);
});

test("leaving the page takes its actions away", async () => {
  function Switch() {
    const [on, setOn] = useState(true);
    return (
      <>
        <button type="button" onClick={() => setOn(false)}>
          leave
        </button>
        {on && <Page labels={["Only"]} onRun={() => {}} />}
      </>
    );
  }
  const { user } = setup(<Switch />);
  await screen.findByRole("button", { name: "Only" });
  await user.click(screen.getByRole("button", { name: "leave" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Only" })).toBeNull());
});

test("filters stay in place and add a Filter action that opens them in a dialog with Done", async () => {
  const { user } = setup(
    <PageFilters label="Filter roll calls" order={5}>
      <label>
        Title <input defaultValue="" />
      </label>
    </PageFilters>,
  );
  expect(screen.getAllByLabelText("Title")).toHaveLength(1);
  await user.click(await screen.findByRole("button", { name: "Filter roll calls" }));
  const dialog = await screen.findByRole("dialog", { name: "Filter roll calls" });
  // Mounted once: in the dialog while it is open, not also in place.
  expect(screen.getAllByLabelText("Title")).toHaveLength(1);
  expect(within(dialog).getByLabelText("Title")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getAllByLabelText("Title")).toHaveLength(1);
});

test("a phone-only filter shows in the dialog and nothing in place", async () => {
  const { user } = setup(<PageFilters label="Group or Club" order={1} phone={<p>Pick one</p>} />);
  expect(screen.queryByText("Pick one")).toBeNull();
  await user.click(await screen.findByRole("button", { name: "Group or Club" }));
  expect(within(await screen.findByRole("dialog")).getByText("Pick one")).toBeTruthy();
});

test("a dialog button offers its dialog as the page action, and hides its own button on a phone", async () => {
  const { user } = setup(
    <DialogButton label="Add several" title="Add several students" pageAction={{ key: "bulk", icon, order: 0 }}>
      <p>The form</p>
    </DialogButton>,
  );
  // Styles don't apply here: the page's own button is the one hidden below md, the other floats.
  const [own, floating] = await screen.findAllByRole("button", { name: "Add several" }).then((all) => all.toSorted((a) => (a.className.includes("max-md:hidden") ? -1 : 1)));
  expect(own.className).toContain("max-md:hidden");
  expect(floating.className).not.toContain("max-md:hidden");
  await user.click(floating);
  expect(await screen.findByRole("dialog", { name: "Add several students" })).toBeTruthy();
});

test("a dialog button can start open", async () => {
  setup(
    <DialogButton label="Add" title="New entry" defaultOpen>
      <p>The form</p>
    </DialogButton>,
  );
  expect(await screen.findByRole("dialog", { name: "New entry" })).toBeTruthy();
});
