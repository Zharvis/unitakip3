"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Card, btn } from "@/components/ui";
import type { PickerTitle } from "@/modules/attendance/components/title-picker";
import { NewRollCallDialog } from "../new-roll-call-dialog";

/**
 * `/attendance/new`: New roll call's title picker, open at once. Cancel goes back to the Roll calls
 * list; behind the picker the page only links there.
 */
export function NewRollCallLaunch({ titles }: { titles: readonly PickerTitle[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [picking, setPicking] = useState(true);

  return (
    <>
      <Card className="flex flex-col items-start gap-3">
        <Link href="/attendance" className={btn.secondary}>
          {t("attendance.start.back")}
        </Link>
      </Card>
      {picking && (
        <NewRollCallDialog
          titles={titles}
          onClose={() => {
            setPicking(false);
            router.push("/attendance");
          }}
        />
      )}
    </>
  );
}
