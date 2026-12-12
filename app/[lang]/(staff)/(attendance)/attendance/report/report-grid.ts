import { byCell, createGridFocus, definePrimitive, selects, type GridCell, type GridFocusReason } from "@ui-sdk/core";

type ReportGridOptions = {
  /** Only an editing matrix is a grid; a read-only one stays a plain table. */
  editing: boolean;
  rows: number;
  cols: number;
  onMove?: (cell: GridCell, reason: GridFocusReason) => void;
};

/** The report matrix as a grid: one Tab stop, and arrows, Home/End and Page Up/Down between cells. */
export const reportGrid = definePrimitive({
  name: "report-grid",
  options: { editing: "boolean", rows: "number", cols: "number", onMove: "callback" },
  state: (options: ReportGridOptions) => ({ editing: options.editing, active: null as GridCell | null }),
  sync: (options) => ({ editing: options.editing }),
  api: (context) => ({
    grid: createGridFocus(context, {
      key: "active",
      rows: () => context.options().rows,
      cols: () => context.options().cols,
      onMove: (cell, { reason }) => context.options().onMove?.(cell, reason),
    }),
  }),
  slots: (slot) => ({
    root: slot({
      role: (state) => (state.editing ? "grid" : "table"),
      roles: ["grid", "table"],
      keys: { none: "Each cell's button handles them." },
    }),
    cell: slot<{ id: string; row: number; col: number }>({
      props: { id: "string", row: "number", col: "number" },
      selects: selects({ active: byCell }),
      attrs: (state, { api, props }) => ({ tabindex: api.grid.tabIndex(state, props) }),
      on: {
        keydown: (event, { api }) => api.grid.keydown(event as KeyboardEvent),
        pointerdown: (event, { api, props }) => api.grid.focus(props, { reason: "item-press", event }),
      },
      bind: (el, { api, props }) => api.grid.bind(el, props),
    }),
  }),
});
