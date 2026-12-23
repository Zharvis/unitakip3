import { GuestShell } from "../guest-shell";

/** A Guest's pages, all under /guest: the Guest shell (see GuestShell). */
export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return <GuestShell>{children}</GuestShell>;
}
