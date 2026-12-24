# UI components: ui-sdk

Every interactive control in the app is a [ui-sdk](https://ui-sdk.dev) part (`@ui-sdk/react`). ui-sdk
supplies behaviour (keyboard, focus, ARIA, popups in the top layer, form values) and no styles; the
look comes from our tokens in `app/globals.css` (see `DESIGN.md`).

Before touching UI, follow the `ui-sdk` skill and read `node_modules/@ui-sdk/react/docs/llms.txt`,
then the page of each component you use (`docs/components/<name>.md`). The docs match the installed
version; APIs differ from other headless libraries, so don't guess.

## The wrapper layer: `components/ui/`

Pages and Modules import controls from `@/components/ui/<component>`, never from `@ui-sdk/react/*`
directly. A wrapper is the ui-sdk part with the house classes applied, so the look of a control
is defined in one file. A design change is made there, not in pages.

| File | Exports |
| --- | --- |
| `index.tsx` | Layout primitives (`Card`, `PageHeader`, `Badge`, `Notice`, `Empty`, `Dot`) and the class strings `btn`, `input`, `label`, `backLink` |
| `button.tsx` | `Button` (`variant`: a key of `btn`; without it, styled by `className` alone) |
| `input.tsx` | `Input` (`unstyled` for a non-field look), `Textarea`, `InputGroup`, `InputClear` |
| `field.tsx` | `Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldSet`, `FieldLegend` |
| `select.tsx` | `Select`, `SelectTrigger` (`unstyled` for a non-field look), `SelectContent`, `SelectItem`, `SelectGroup`, `SelectGroupLabel`, `SelectSeparator`, `SelectValue` |
| `checkbox.tsx`, `switch.tsx` | `Checkbox`, `CheckboxGroup`, `Switch` |
| `dialog.tsx` | `Dialog` (rendered while open: `title`, `onClose`, `swipeToClose`); for a dialog with its own layout: `DialogRoot`, `DialogContent`, `DialogTitle`, `DialogDescription`, `DialogClose`, `DialogCloseIcon`, `DialogTrigger` |
| `alert-dialog.tsx` | `ConfirmDialog` (rendered while open: `title`, `onConfirm`, `onClose`; replaces `window.confirm`) and the `AlertDialog*` parts |
| `drawer.tsx` | `Drawer`, `DrawerTrigger`, `DrawerBackdrop`, `DrawerContent` (bottom sheet or side panel by `data-side`), `DrawerTitle`, `DrawerDescription`, `DrawerClose` |
| `popover.tsx` | `Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverClose`, `PopoverTitle`, `PopoverDescription` |
| `hover-card.tsx` | `HoverCard`, `HoverCardTrigger` (a link), `HoverCardContent`: a preview that opens on hover or keyboard focus (the rail's flyout of an area's pages) |
| `menu.tsx` | `Menu`, `MenuTrigger` (`variant`), `MenuContent`, `MenuItem`, `MenuItemIcon`, `MenuGroup`, `MenuGroupLabel`, `MenuSeparator` |
| `tooltip.tsx` | `Tip`, `Tooltip`, `TooltipTrigger`, `TooltipContent`, `createTooltipController` |
| `toast.tsx` | `ToastRegion`, `Toast`, `ToastTitle`, `ToastAction`, `ToastClose`, `createToaster` (the app's one-toast component is `components/toast.tsx`) |
| `segmented-control.tsx` | `SegmentedControl`, `SegmentedControlItem`: one choice out of a few, shown as a pill of segments |
| `autocomplete.tsx` | `Autocomplete`, `AutocompleteInput` (`unstyled`), `AutocompleteContent`, `AutocompleteList`, `AutocompleteItem`, `AutocompleteClear`, `AutocompleteEmpty`, `AutocompleteGroup`, `AutocompleteGroupLabel`: free text with suggestions (the search palette) |
| `command.tsx` | `Command`, `CommandInput`, `CommandList`, `CommandItem`, `CommandGroup`, `CommandGroupLabel`, `CommandEmpty`: a search field over an always-shown list (the Duties cell picker) |
| `toolbar.tsx` | `Toolbar`, `ToolbarButton`, `ToolbarGroup`, `ToolbarSeparator`: buttons and toggles behind one tab stop |
| `tabs.tsx` | `Tabs`, `TabsList`, `TabsTab`, `TabsPanel`: segments that switch a panel |
| `toggle.tsx` | `Toggle`, `ToggleGroup`, `ToggleIcon`: a button that stays pressed (replaces `aria-pressed` buttons) |
| `radio.tsx` | `Radio`, `RadioRow`, `RadioMark`, `RadioGroup`, `RadioIndicator`, `createRadioGroupController` |
| `collapsible.tsx` | `Collapsible`, `CollapsibleTrigger`, `CollapsiblePanel` (replaces `<details>`), `CollapsibleChevron` (the trigger's turning chevron) |
| `calendar.tsx`, `slider.tsx`, `color-picker.tsx` | The `Calendar*`, `Slider*` and `ColorPicker*` parts |
| `date-picker.tsx` | `DatePicker`, `DatePickerInput`, `DatePickerTrigger` (icon over the input's end), `DatePickerContent`, `DatePickerPreset`, `DatePickerClear`, `DatePickerHint`; the calendar inside is the `Calendar*` parts |
| `time-input.tsx` | `TimeInput` (renders its segments; `unstyled` for a control that draws its own box), `TimeInputSegment` |
| `number-input.tsx` | `NumberInput`, `NumberInputGroup`, `NumberInputControl`, `NumberInputDecrement`, `NumberInputIncrement` |
| `avatar.tsx` | `Avatar`, `AvatarImage`, `AvatarFallback` |
| `pagination.tsx` | `Pagination`, `PaginationList`, `PaginationItem`, `PaginationPrevious`, `PaginationNext`, `PaginationLink`, `PaginationEllipsis` |
| `scroll-area.tsx` | `ScrollArea`: root, viewport, content and house scrollbars in one (`axis`, `className` for the box, `viewportClassName`, `contentClassName`, `viewportRef`; `role`, `aria-label` and `tabIndex` land on the scroller) |

Date and time fields are `DateField`, `TimeField` and `DateTimeField` in `components/date-time-inputs.tsx`:
ui-sdk's Date Picker (with the calendar, Today and Clear) and Time Input, set to the locale's `intlLocale`
(`en-GB` for English: day-first dates, 24h clock),
the facility's time zone and the locale's first weekday. Every `TimeField` (so `DateTimeField` too) has a
clock button: `ClockPicker` in `components/clock-picker.tsx`, a round 24-hour dial where you pick the hour
(1–12 outside, 13–00 inside), then the minute. Each face is a `RadioGroup`, so arrows and Enter work; a drag
or a tap between numbers picks by position through `dialValue` in `lib/clock-dial.ts`. They type and show dates and times the way
`Intl` writes them for that locale, not `dateFormat`/`timeFormat` from `locale.json` (those still format
text the app displays), and submit ISO values (`YYYY-MM-DD`, `HH:mm`, `YYYY-MM-DDTHH:mm`).
Newer/older paging is `components/pager.tsx`, and the colour field is `components/color-picker.tsx`.

A component without a file here gets one, named after it, the first time it is needed. A wrapper:

- keeps the part's own props and adds at most a `variant`; `className` is merged with `cx` from
  `components/ui/cx.ts` (a part's `className` may be a function of its state);
- styles state from the part's data attributes (`data-open:`, `data-checked:`, `data-highlighted:`,
  `data-disabled:`, `data-starting-style:`, `data-ending-style:`), never from React state;
- needs `"use client"` only when it holds state, handlers or render functions of its own.

## Rules

- **No bare controls.** No `<button>`, `<input>`, `<select>`, `<textarea>`, `<dialog>`, `<details>`
  or `popover` attribute in app code, and no hand-written `role="switch" | "tab" | "tablist" |
  "listbox" | "option" | "combobox" | "menu" | "dialog" | "radiogroup" | "toolbar" | "tooltip"`. Use
  the part. `<input type="hidden">` stays native. Live regions (`role="status"`, `role="alert"`),
  landmarks (`role="region"`, `role="search"`) and `role="group"` stay as they are.
- **Hints are tooltips, never `title`.** Wrap a control in `<Tip label="…">`: it names an icon-only
  control, `describe` adds a hint to one that has a name, and `truncated` shows cut-off text only
  while it's cut off. In a dense table or list, don't mount one per cell: put `data-tip="…"` on the
  cells and use `useCellTips` from `components/cell-tips.tsx`, one shared tooltip on hover and focus.
- **Grids use `createGridFocus`.** Something laid out in rows and columns that the arrow keys move
  through is a primitive built on `createGridFocus` from `@ui-sdk/core`, like `reportGrid` in
  `report-grid.ts` behind the attendance report's Edit cells: one Tab stop, the arrows, Home/End and
  Page Up/Down, right to left included. Move focus from code with `grid.focus(cell)`, never
  `el.focus()`, which leaves the grid's tab stop behind.
- **Name every control**: `FieldLabel`, the component's own label or title part, or `aria-label`.
  Translated strings come from `t(...)` as before; a new string needs its key in every locale
  (`pnpm i18n:check`).
- **Forms stay server-action forms.** A control with a `name` submits with its `<form>`, `Select`,
  `Checkbox` and `Switch` included. A `Select` item with `value=""` submits `""`, like a native
  empty option. A `Checkbox` or `Switch` submits `value` (default `"on"`) only while checked.
- **State goes through the change callbacks** (`onValueChange`, `onCheckedChange`, `onOpenChange`),
  not DOM listeners.
- **Scroll regions are `ScrollArea`**: a page's or panel's own scroller (drawer bodies, long lists, wide
  tables) uses it, not `overflow-auto`. Popup panels (Select, Menu, Autocomplete, Command list, Dialog
  and Popover content) keep native scrolling: the popup is its own scroller and its part keeps the
  highlighted item in view.
- **Popups render in place** in the top layer: no portals, no positioning code. Selectors like
  `space-y-*`, `divide-y` or `& > *` on a parent also match open popup content among its children.
- **Lists are keyed by value or id**, never by index.
- A piece ui-sdk doesn't ship is built from `@ui-sdk/core` behaviours (the skill's
  `references/create-component.md`), not hand-rolled.

## Tests

Component tests are `*.test.tsx` next to the component, run in jsdom by the `ui` Vitest project
(`pnpm test:ui`, also part of `pnpm test`). `test/ui-setup.ts` holds the stubs jsdom needs. Test
what we wired: names, submitted values, callbacks, where focus goes. ui-sdk's own behaviour is
already tested upstream. Layout, colour contrast and popup placement need a real browser:
`pnpm look --as staff /home` takes screenshots of any page as any kind of User (README, "Looking at
pages").
