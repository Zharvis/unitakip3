"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { callAction } from "@/lib/call-action";
import type { Message } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";
import { DetailSkeleton } from "@/components/skeleton";
import { Card, Notice, btn } from "@/components/ui";
import { createRollCall } from "../actions";

/**
 * Auto-launches an open Roll call when `/attendance/new` is opened directly (e.g. from Home).
 * Runs client-side on mount (never during SSR/prefetch) so hovering a link never creates a row.
 */
export function InstantLaunch() {
  const { t } = useI18n();
  const started = useRef(false);
  const [error, setError] = useState<Message | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void callAction(createRollCall).then((res) => {
      if (res?.error) setError(res.error);
    });
  }, []);

  if (error) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <Notice tone="danger">{t.message(error)}</Notice>
        <Link href="/attendance" className={btn.secondary}>
          {t("attendance.start.back")}
        </Link>
      </Card>
    );
  }

  return <DetailSkeleton label={t("common.loading")} />;
}
