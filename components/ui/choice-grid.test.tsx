import { checkDirection, checkServer, mount } from "@ui-sdk/core/testing";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ChoiceGrid, ChoiceGridCell, choiceGrid } from "@/components/ui/choice-grid";

const values = ["a", "b", "c", "d", "e", "f"];
const markup = `<root aria-label="Letters">
  <row><cell value="a" row="0" col="0">A</cell><cell value="b" row="0" col="1">B</cell><cell value="c" row="0" col="2">C</cell></row>
  <row><cell value="d" row="1" col="0">D</cell><cell value="e" row="1" col="1">E</cell><cell value="f" row="1" col="2">F</cell></row>
</root>`;

function Letters(props: Partial<React.ComponentProps<typeof ChoiceGrid>>) {
  return (
    <ChoiceGrid aria-label="Letters" values={values} columns={3} {...props}>
      {(cell) => <ChoiceGridCell {...cell}>{cell.value.toUpperCase()}</ChoiceGridCell>}
    </ChoiceGrid>
  );
}

test("it is a named grid of rows and cells with the chosen one selected", () => {
  render(<Letters selected="e" />);

  const grid = screen.getByRole("grid", { name: "Letters" });
  expect(grid.querySelectorAll('[role="row"]')).toHaveLength(2);
  expect(screen.getAllByRole("gridcell").map((cell) => cell.getAttribute("aria-selected"))).toEqual(
    ["false", "false", "false", "false", "true", "false"],
  );
});

test.each([
  { selected: "e", preferred: "b", stop: "E" },
  { selected: null, preferred: "b", stop: "B" },
  { selected: null, preferred: null, stop: "A" },
  { selected: "z", preferred: "b", stop: "A" },
])("with $selected chosen and $preferred preferred, the one tab stop is $stop", ({ selected, preferred, stop }) => {
  render(<Letters selected={selected} preferred={preferred} />);

  expect(screen.getAllByRole("gridcell").filter((cell) => cell.tabIndex === 0).map((cell) => cell.textContent)).toEqual([stop]);
});

test.each([
  { keys: "{ArrowRight}", lands: "B" },
  { keys: "{ArrowDown}", lands: "D" },
  { keys: "{ArrowDown}{ArrowRight}{ArrowRight}{ArrowUp}", lands: "C" },
  { keys: "{ArrowLeft}", lands: "A" },
  { keys: "{End}", lands: "C" },
  { keys: "{ArrowDown}{End}{Home}", lands: "D" },
])("from the first cell, $keys moves focus to $lands", async ({ keys, lands }) => {
  const user = userEvent.setup();
  render(<Letters />);

  await user.tab();
  await user.keyboard(keys);

  expect(document.activeElement?.textContent).toBe(lands);
  expect(screen.getAllByRole("gridcell").filter((cell) => cell.tabIndex === 0)).toEqual([document.activeElement]);
});

test.each([
  { how: "a press on the chosen cell", keys: null, chosen: "e" },
  { how: "Enter", keys: "{Tab}{ArrowLeft}{Enter}", chosen: "d" },
  { how: "Space", keys: "{Tab}{ArrowUp}[Space]", chosen: "b" },
])("$how chooses $chosen", async ({ keys, chosen }) => {
  const user = userEvent.setup();
  const onChoose = vi.fn();
  render(<Letters selected="e" onChoose={onChoose} />);

  if (keys) await user.keyboard(keys);
  else await user.click(screen.getByRole("gridcell", { name: "E" }));

  expect(onChoose).toHaveBeenCalledTimes(1);
  expect(onChoose.mock.calls[0][0]).toBe(chosen);
});

test("arrows flip in right to left, and it renders on the server", async () => {
  checkServer(choiceGrid, { values, columns: 3, selected: "b" }, markup);
  await checkDirection(choiceGrid, { values, columns: 3 }, markup);

  const view = mount(choiceGrid, { values, columns: 3 }, markup);
  try {
    view.root.setAttribute("dir", "rtl");
    await view.keys("Tab", "ArrowLeft");
    expect(document.activeElement?.textContent).toBe("B");
  } finally {
    view.unmount();
  }
});
