"use client";

// A grid of choices in equal rows, like the hours of a clock: one tab stop, arrow keys by row and
// column, Enter, Space or a press chooses. ui-sdk ships no such component, so this is a primitive
// of ours on its `createGridFocus` behaviour (docs/ui-sdk.md, "A piece ui-sdk doesn't ship").

import { byCell, createGridFocus, definePrimitive, type GridCell, selects } from "@ui-sdk/core";
import { createParts, type PartProps } from "@ui-sdk/react/primitive";
import { Fragment } from "react";
import { cx } from "@/components/ui/cx";

type ChoiceGridOptions = {
  /** Every choice, in reading order. */
  values?: string[];
  columns?: number;
  /** The chosen value, marked `aria-selected`. */
  selected?: string | null;
  /** The choice that holds the tab stop while nothing is chosen. */
  preferred?: string | null;
  /** Runs on every press of a choice, the chosen one included. */
  onChoose?: (value: string, event?: Event) => void;
};

type CellProps = { value: string; row: number; col: number };

const cellOf = (index: number, columns: number): GridCell | null =>
  index < 0 ? null : { row: Math.floor(index / columns), col: index % columns };

export const choiceGrid = definePrimitive({
  name: "choice-grid",
  options: { values: "value", columns: "number", selected: "string", preferred: "string", onChoose: "callback" },
  controlled: [],
  state: ({ values = [], columns = 1, selected = null, preferred = null }: ChoiceGridOptions) => ({
    selected,
    active: cellOf(values.indexOf(selected ?? preferred ?? ""), columns),
  }),
  sync: (options) => ({ selected: options.selected ?? null }),
  api: (context) => ({
    grid: createGridFocus(context, {
      key: "active",
      rows: () => {
        const { values = [], columns = 1 } = context.options();
        return Math.ceil(values.length / columns);
      },
      cols: () => context.options().columns ?? 1,
    }),
    choose: (value: string, event?: Event) => context.options().onChoose?.(value, event),
  }),
  slots: (slot) => ({
    root: slot({ role: "grid", keys: { none: "Focus stays on a cell, whose keydown handles them." } }),
    row: slot({ role: "row" }),
    cell: slot<CellProps>({
      props: { value: "string", row: "number", col: "number" },
      role: "gridcell",
      focus: "roving",
      selects: selects({ active: byCell, selected: ({ key }) => [key, null] }),
      keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "mod+Home", "mod+End", "Enter", " "],
      attrs: (state, { key, props, api }) => ({
        tabindex: api.grid.tabIndex(state, props),
        "aria-selected": String(state.selected === key),
        "data-selected": state.selected === key ? "" : undefined,
      }),
      press: ({ api, key }, event) => api.choose(key, event),
      on: {
        keydown: (event, { api, key }) => {
          if (api.grid.keydown(event) || event.defaultPrevented) return;
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          api.choose(key, event);
        },
        pointerdown: (event, { api, props }) => {
          api.grid.focus(props, { reason: "item-press", event });
        },
      },
      bind: (el, { api, props }) => api.grid.bind(el, props),
    }),
  }),
  agent: { actions: ["choose"] },
});

const parts = createParts(choiceGrid, { root: "div", row: "div", cell: "div" });

/**
 * The grid. Name it with `aria-label`. Its children are a function of each cell, which renders a
 * `ChoiceGridCell` from it: `(cell) => <ChoiceGridCell {...cell}>…</ChoiceGridCell>`.
 */
export function ChoiceGrid({
  values,
  columns,
  rowClassName,
  children,
  ...props
}: Omit<ChoiceGridOptions, "values" | "columns"> &
  Omit<PartProps<"div">, "children"> & {
    values: string[];
    columns: number;
    rowClassName?: string;
    children: (cell: CellProps) => React.ReactNode;
  }) {
  const rows = Array.from({ length: Math.ceil(values.length / columns) }, (_, row) =>
    values.slice(row * columns, (row + 1) * columns),
  );
  return (
    <parts.Root {...props} values={values} columns={columns}>
      {rows.map((row, r) => (
        <parts.Row key={row[0]} className={rowClassName}>
          {row.map((value, col) => (
            <Fragment key={value}>{children({ value, row: r, col })}</Fragment>
          ))}
        </parts.Row>
      ))}
    </parts.Root>
  );
}

export function ChoiceGridCell({ className, ...props }: React.ComponentProps<typeof parts.Cell>) {
  return <parts.Cell {...props} className={cx("cursor-pointer select-none", className)} />;
}
