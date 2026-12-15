"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Takes `?add=1` off the URL once the add dialog has opened from it, keeping the other
 * parameters: a reload, Back or a shared link must not open the dialog again.
 */
export function ClearAddParam() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const add = search.get("add");
  useEffect(() => {
    if (add === null) return;
    const rest = new URLSearchParams(search.toString());
    rest.delete("add");
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [add, search, pathname, router]);
  return null;
}
