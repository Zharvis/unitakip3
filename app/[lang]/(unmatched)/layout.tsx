import { Suspense } from "react";
import { getSupabase, resolveActiveViewer } from "@/lib/auth";
import { ViewerShell } from "../viewer-shell";

/**
 * Every URL no page matches ([...path]), shown as not found in the viewer's own shell like
 * (settings) does. Unlike there, nobody is sent away: signed-out visitors (who reach this only
 * under a public prefix such as /privacy/…, see isPublicPath), pending users, Student-role users
 * without a Student and Guests without a Module get it without a shell.
 */
export default function UnmatchedLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <ViewerFrame>{children}</ViewerFrame>
    </Suspense>
  );
}

async function ViewerFrame({ children }: { children: React.ReactNode }) {
  const viewer = await resolveActiveViewer(await getSupabase());
  if (viewer.status !== "ok") return <main className="flex flex-1 flex-col justify-center px-4">{children}</main>;
  return <ViewerShell role={viewer.user.role}>{children}</ViewerShell>;
}
