import { expect, it, vi } from "vitest";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));

import PlannedPage from "./page";

it("sends the old Planned page to the Taslak page's Scheduled publishing section", () => {
  PlannedPage();

  expect(redirect).toHaveBeenCalledExactlyOnceWith("/duties/draft#planned");
});
