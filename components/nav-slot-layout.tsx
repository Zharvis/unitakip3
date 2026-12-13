"use client";

import { createContext, useContext } from "react";

/**
 * How the bell and the account menu draw themselves where the shell puts them: a full-width row
 * at the bottom of the sidebar (`row`), or an icon in the rail, the phone's Home header or the tab
 * bar (`icon`, the default).
 */
export type NavSlotLayout = "row" | "icon";

const NavSlotLayoutContext = createContext<NavSlotLayout>("icon");

export const NavSlotLayoutProvider = NavSlotLayoutContext.Provider;

export function useNavSlotLayout(): NavSlotLayout {
  return useContext(NavSlotLayoutContext);
}
