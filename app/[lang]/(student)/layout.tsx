import { StudentShell } from "../student-shell";

/** A Student account's pages: the Student account's shell (see StudentShell). */
export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return <StudentShell>{children}</StudentShell>;
}
