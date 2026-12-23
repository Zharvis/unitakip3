import { hasAppAccess, type Role } from "@/lib/access";
import { GuestShell } from "./guest-shell";
import { StaffShell } from "./staff-shell";
import { StudentShell } from "./student-shell";

/**
 * The shell of a User with `role` in a Facility, for the pages every kind of User shares (Settings,
 * unknown URLs). It only picks the shell, which sends away anyone who may not use it.
 */
export function ViewerShell({ role, children }: { role: Role; children: React.ReactNode }) {
  if (role === "guest") return <GuestShell>{children}</GuestShell>;
  return hasAppAccess(role) ? <StaffShell>{children}</StaffShell> : <StudentShell>{children}</StudentShell>;
}
