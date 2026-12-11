import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DutiesWorkspace } from "./duties-workspace";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

beforeEach(() =>
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
);
afterEach(() => vi.unstubAllGlobals());

function setup() {
  render(
    <DutiesWorkspace
      rounds={[]}
      dutyTypes={[]}
      students={[{ id: 1, firstName: "Ada", lastName: "Lovelace", isActive: true, groupIds: [] }]}
      groups={[]}
    />,
  );
  return userEvent.setup();
}

test("the view switch is a tab list: Round matrix first, Current round on demand", async () => {
  const user = setup();
  const matrix = screen.getByRole("tab", { name: "Round matrix" });
  const current = screen.getByRole("tab", { name: "Current round" });
  expect(matrix.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel", { name: "Round matrix" })).toBeTruthy();

  await user.click(current);
  expect(current.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel", { name: "Current round" }).textContent).toContain("No round");
  expect(screen.queryByRole("tabpanel", { name: "Round matrix" })).toBeNull();

  await user.keyboard("{ArrowLeft}");
  expect(matrix.getAttribute("aria-selected")).toBe("true");
});

test("Coverage and Fairness open their drawers and say so on their buttons", async () => {
  const user = setup();
  const coverage = screen.getByRole("button", { name: /^Coverage/ });
  const fairness = screen.getByRole("button", { name: "Fairness" });
  expect(coverage.getAttribute("aria-expanded")).toBe("false");

  await user.click(coverage);
  await screen.findByRole("dialog", { name: "Coverage" });
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(coverage);

  await user.click(fairness);
  await screen.findByRole("dialog", { name: "Fairness tally" });
  expect(fairness.getAttribute("aria-expanded")).toBe("true");
});
