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
| `menu.tsx` | `Menu`, `MenuTrigger` (`variant`), `MenuContent`, `MenuItem`, `MenuItemIcon`, `MenuGroup`, `MenuGroupLabel`, `MenuSeparator` |
| `tooltip.tsx` | `Tooltip`, `TooltipTrigger`, `TooltipContent`, `createTooltipController` |
| `toast.tsx` | `ToastRegion`, `Toast`, `ToastTitle`, `ToastAction`, `ToastClose`, `createToaster` (the app's one-toast component is `components/toast.tsx`) |
| `segmented-control.tsx` | `SegmentedControl`, `SegmentedControlItem`: one choice out of a few, shown as a pill of segments |
| `autocomplete.tsx` | `Autocomplete`, `AutocompleteInput` (`unstyled`), `AutocompleteContent`, `AutocompleteList`, `AutocompleteItem`, `AutocompleteClear`, `AutocompleteEmpty`: free text with suggestions (the shell's search) |
| `command.tsx` | `Command`, `CommandInput`, `CommandList`, `CommandItem`, `CommandGroup`, `CommandGroupLabel`, `CommandEmpty`: a search field over an always-shown list (the Duties cell picker) |
| `toolbar.tsx` | `Toolbar`, `ToolbarButton`, `ToolbarGroup`, `ToolbarSeparator`: buttons and toggles behind one tab stop |
| `tabs.tsx` | `Tabs`, `TabsList`, `TabsTab`, `TabsPanel`: segments that switch a panel |
| `toggle.tsx` | `Toggle`, `ToggleGroup`, `ToggleIcon`: a button that stays pressed (replaces `aria-pressed` buttons) |
| `radio.tsx` | `Radio`, `RadioGroup` |
| `collapsible.tsx` | `Collapsible`, `CollapsibleTrigger`, `CollapsiblePanel` (replaces `<details>`) |
| `calendar.tsx`, `slider.tsx`, `color-picker.tsx` | The `Calendar*`, `Slider*` and `ColorPicker*` parts |
| `choice-grid.tsx` | `ChoiceGrid`, `ChoiceGridCell`: our own primitive on `createGridFocus`, a 2-D grid of choices (the clock) |

Date and time fields are `DateInput`, `TimeInput` and `DateTimeInput` in `components/date-time-inputs.tsx`
(they parse and format with the app's locale rules, which ui-sdk's own date parts don't follow), and
the colour field is `components/color-picker.tsx`.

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
  the part. `<input type="hidden">` stays native. One exception: the attendance report matrix's Edit
  cells (`EditCell` in `report-matrix.tsx`) are native buttons, because a report has thousands of
  them and a ui-sdk Toggle costs about four times as much to mount. Live regions (`role="status"`, `role="alert"`),
  landmarks (`role="region"`, `role="search"`) and `role="group"` stay as they are.
- **Name every control**: `FieldLabel`, the component's own label or title part, or `aria-label`.
  Translated strings come from `t(...)` as before; a new string needs its key in every locale
  (`pnpm i18n:check`).
- **Forms stay server-action forms.** A control with a `name` submits with its `<form>`, `Select`,
  `Checkbox` and `Switch` included. A `Select` item with `value=""` submits `""`, like a native
  empty option. A `Checkbox` or `Switch` submits `value` (default `"on"`) only while checked.
- **State goes through the change callbacks** (`onValueChange`, `onCheckedChange`, `onOpenChange`),
  not DOM listeners.
- **Popups render in place** in the top layer: no portals, no positioning code. Selectors like
  `space-y-*`, `divide-y` or `& > *` on a parent also match open popup content among its children.
- **Lists are keyed by value or id**, never by index.
- A piece ui-sdk doesn't ship is built from `@ui-sdk/core` behaviours (the skill's
  `references/create-component.md`), not hand-rolled.

## Tests

Component tests are `*.test.tsx` next to the component, run in jsdom by the `ui` Vitest project
(`pnpm test:ui`, also part of `pnpm test`). `test/ui-setup.ts` holds the stubs jsdom needs. Test
what we wired: names, submitted values, callbacks, where focus goes. ui-sdk's own behaviour is
already tested upstream. Layout, colour contrast and popup placement need a real browser.
