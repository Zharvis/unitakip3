"use client";

import { useEffect } from "react";
import { callAction } from "@/lib/call-action";
import { useI18n } from "@/lib/i18n/client";
import { getCurrentPushSubscription } from "@/lib/push-client";
import { syncPushLocaleAction } from "@/app/[lang]/inbox-actions";

/**
 * Mounted in the authenticated staff, student and Guest shells. On mount and whenever the UI language
 * changes, silently syncs this browser's active push subscription `locale` with the server.
 */
export function PushLocaleSync() {
  const { locale } = useI18n();

  useEffect(() => {
    let cancelled = false;
    void getCurrentPushSubscription()
      .then((sub) => {
        if (!cancelled && sub?.endpoint) {
          return callAction(() => syncPushLocaleAction(sub.endpoint, locale));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [locale]);

  return null;
}
