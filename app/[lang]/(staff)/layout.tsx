import { StaffShell } from "../staff-shell";

/** Staff pages: the staff shell (see StaffShell); each page checks staff access itself. */
export default function StaffLayout({ children }: LayoutProps<"/[lang]">) {
  return <StaffShell>{children}</StaffShell>;
}
