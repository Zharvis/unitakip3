import { expect, it, vi } from "vitest";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));

import LocationsPage from "./page";

it("sends the old Locations page to Locations in Administration -> Schedules", () => {
  LocationsPage();

  expect(redirect).toHaveBeenCalledExactlyOnceWith("/administration/schedules#locations");
});
