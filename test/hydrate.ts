import { act } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { vi } from "vitest";

/**
 * Renders `ui` to HTML, lets jsdom parse it as a browser would and hydrates it, returning every
 * error React reported: a hydration mismatch, or markup the parser moved (a `<div>` inside a `<p>`
 * closes the `<p>`). A mismatch makes React throw the server's markup away and render it again, so
 * a tap during page load lands on a node that is gone. Mock what the component reads the same way
 * for both renders.
 */
export async function hydrationErrors(ui: React.ReactElement): Promise<string[]> {
  const errors: string[] = [];
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(ui);
  const consoleError = vi.spyOn(console, "error").mockImplementation((...args) => errors.push(args.map(String).join(" ")));
  let root: Root | undefined;
  try {
    await act(async () => {
      root = hydrateRoot(container, ui, { onRecoverableError: (error) => errors.push(String(error)) });
    });
  } finally {
    consoleError.mockRestore();
    act(() => root?.unmount());
    container.remove();
  }
  return errors;
}
