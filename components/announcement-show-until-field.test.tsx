import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { AnnouncementShowUntilField } from "@/components/announcement-show-until-field";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const submitted = () => Object.fromEntries(new FormData(document.querySelector("form")!));

test.each([
  { defaultValue: undefined, value: "", clear: false },
  { defaultValue: "2026-10-16", value: "2026-10-16", clear: true },
])("with default $defaultValue it submits show_until='$value' and offers its clear button: $clear", ({ defaultValue, value, clear }) => {
  render(
    <form>
      <AnnouncementShowUntilField defaultValue={defaultValue} />
    </form>,
  );

  expect(screen.getByRole("textbox", { name: "Show until (optional)" })).toBeTruthy();
  expect(submitted()).toEqual({ show_until: value });
  expect(screen.queryAllByRole("button", { name: "Clear date" })).toHaveLength(clear ? 1 : 0);
});

test("its clear button empties the date and leaves, without submitting the form", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <AnnouncementShowUntilField defaultValue="2026-10-16" />
    </form>,
  );

  await user.click(screen.getByRole("button", { name: "Clear date" }));

  expect(submitted()).toEqual({ show_until: "" });
  expect(screen.queryByRole("button", { name: "Clear date" })).toBeNull();
  expect(onSubmit).not.toHaveBeenCalled();

  await user.type(screen.getByRole("textbox", { name: "Show until (optional)" }), "01/11/2026");
  await user.tab();
  expect(submitted()).toEqual({ show_until: "2026-11-01" });
  expect(screen.getByRole("button", { name: "Clear date" })).toBeTruthy();
});
