import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PublishedToast } from "./published-toast";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

afterEach(() => window.history.replaceState(null, "", "/"));

test.each([
  [3, "Plan published · 3 students notified"],
  [1, "Plan published · 1 student notified"],
  [0, "Plan published · nobody notified"],
])("after publishing to %i Students it says so once, and drops ?published from the address", async (count, text) => {
  window.history.replaceState(null, "", "/en/duties?published=3&x=1#top");
  render(<PublishedToast notifiedCount={count} />);
  expect(await screen.findByText(text)).toBeTruthy();
  await waitFor(() => expect(window.location.pathname + window.location.search + window.location.hash).toBe("/en/duties?x=1#top"));
});
