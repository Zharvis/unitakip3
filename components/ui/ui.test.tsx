import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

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
