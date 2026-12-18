"use client";

import { useEffect, useState } from "react";
import { Toast, type ToastState } from "@/components/toast";
import { useI18n } from "@/lib/i18n/client";

/**
 * Says a publish worked on the Duties page it landed on (`/duties?published=N`): "Plan published ·
 * N students notified". The `published` parameter leaves the address at once, so a reload or a
 * later visit doesn't say it again.
 */
export function PublishedToast({ notifiedCount }: { notifiedCount: number }) {
  const { t } = useI18n();
  const [toast, setToast] = useState<ToastState | null>(() => ({
    id: 1,
    tone: "ok",
    text: t("duties.draft.published", { count: notifiedCount }),
  }));

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("published")) return;
    url.searchParams.delete("published");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);

  return <Toast toast={toast} onClose={() => setToast(null)} />;
}
