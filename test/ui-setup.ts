import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

// jsdom lacks the top layer, layout and animations ui-sdk's popups read; assigned, not `??=`,
// because jsdom has some of these without the parts that matter.
HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = function () {};
Element.prototype.checkVisibility = () => true;
Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
document.elementFromPoint = () => null;
document.elementsFromPoint = () => [];
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
document.head.append(
  Object.assign(document.createElement("style"), {
    textContent: "[popover] { display: block !important }",
  }),
);

// ui-sdk repeats errors and toasts to screen readers in a region of its own, 100 ms after they show
// and for 7 s. A text query is about the page: under load it would find that copy too, or find it
// after the text itself is gone. A test of what is announced asks for the region by role.
configure({ defaultIgnore: "script, style, [data-ui-sdk-announcer]" });

afterEach(cleanup);
