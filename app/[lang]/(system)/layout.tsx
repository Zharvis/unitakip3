import { SystemShell } from "../system-shell";

/** System console pages: the minimal `/system` shell; each page checks `requireSystemAdmin()` itself. */
export default function SystemLayout({ children }: LayoutProps<"/[lang]">) {
  return <SystemShell>{children}</SystemShell>;
}
