import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@/components/ui/number-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tip } from "@/components/ui/tooltip";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

test("a form of house controls submits each value under its name", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn((e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    return Object.fromEntries(new FormData(e.currentTarget));
  });
  render(
    <form onSubmit={onSubmit}>
      <Field name="name">
        <FieldLabel>Name</FieldLabel>
        <Input defaultValue="Ada" />
      </Field>
      <Field>
        <FieldLabel>Group</FieldLabel>
        <Select name="group" defaultValue="">
          <SelectTrigger />
          <SelectContent>
            <SelectItem value="">Everyone</SelectItem>
            <SelectItem value="a">Group A</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <label>
        <Checkbox name="pinned" value="on" />
        Pinned
      </label>
      <label>
        <Switch name="push" />
        Push
      </label>
      <Button type="submit" variant="primary">
        Save
      </Button>
    </form>,
  );

  await user.click(screen.getByRole("checkbox", { name: "Pinned" }));
  screen.getByRole("switch", { name: "Push" }).focus();
  await user.keyboard(" ");
  await user.click(screen.getByRole("combobox", { name: "Group" }));
  await user.click(await screen.findByRole("option", { name: "Group A" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(onSubmit.mock.results[0].value).toEqual({ name: "Ada", group: "a", pinned: "on", push: "on" });
});

test("a number input submits its plain number, and its step buttons are named", async () => {
  const user = userEvent.setup();
  render(
    <form>
      <Field>
        <FieldLabel>Travel time</FieldLabel>
        <NumberInput name="minutes" min={0} max={10} defaultValue={9}>
          <NumberInputGroup>
            <NumberInputDecrement aria-label="Decrease" />
            <NumberInputControl />
            <NumberInputIncrement aria-label="Increase" />
          </NumberInputGroup>
        </NumberInput>
      </Field>
    </form>,
  );
  const form = document.querySelector("form")!;
  await user.click(screen.getByRole("button", { name: "Increase" }));
  expect(new FormData(form).get("minutes")).toBe("10");
  expect(screen.getByRole("textbox", { name: "Travel time" })).toBeTruthy();
});

test("a scroll area puts role, name and tab stop on the scroller it wraps", () => {
  render(
    <ScrollArea axis="horizontal" role="region" aria-label="Plan" tabIndex={0}>
      <table />
    </ScrollArea>,
  );
  const region = screen.getByRole("region", { name: "Plan" });
  expect(region.getAttribute("data-slot")).toBe("scroll-area-viewport");
  expect(region.tabIndex).toBe(0);
  expect(region.querySelector("table")).toBeTruthy();
});

test("a tip names an icon button, shows on keyboard focus, and can describe one with a name", async () => {
  const user = userEvent.setup();
  render(
    <>
      <Tip label="Close">
        <Button variant="ghostIcon">×</Button>
      </Tip>
      <Tip label="Copies the list" describe>
        <Button>Copy</Button>
      </Tip>
    </>,
  );

  const close = screen.getByRole("button", { name: "Close" });
  await user.tab();
  expect(document.activeElement).toBe(close);
  expect((await screen.findByRole("tooltip")).textContent).toBe("Close");
  expect(screen.getByRole("button", { name: "Copy" }).getAttribute("aria-describedby")).toBeTruthy();
});

test("a required field left empty says so in the page, not in the browser's bubble, until it is filled", async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn((e: React.FormEvent<HTMLFormElement>) => e.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input name="name" required />
      </Field>
      <Button type="submit">Save</Button>
    </form>,
  );
  const input = screen.getByRole("textbox", { name: "Name" });
  expect(screen.queryByText("This field is required.")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(onSubmit).not.toHaveBeenCalled();
  const describedBy = input.getAttribute("aria-describedby") ?? "";
  expect(document.getElementById(describedBy)?.textContent).toBe("This field is required.");
  expect(input.getAttribute("aria-invalid")).toBe("true");

  await user.type(input, "Ada");
  expect(screen.queryByText("This field is required.")).toBeNull();
});
