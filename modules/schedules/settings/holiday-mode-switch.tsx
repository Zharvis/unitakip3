"use client";

import { useState, useTransition } from "react";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import type { ActionState } from "@/lib/action";
import { callAction } from "@/lib/call-action";
import type { Message } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";

/**
 * Holiday mode's manual switch, for admins: one flip, then a question that says what turning it
 * on (or off) does; only the answer saves it. A failed save puts the switch back and says why.
 */
export function HolidayModeSwitch({
  on: initial,
  action,
}: {
  on: boolean;
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
}) {
  const { t } = useI18n();
  const [on, setOn] = useState(initial);
  const [asking, setAsking] = useState<boolean | null>(null);
  const [error, setError] = useState<Message | null>(null);
  const [pending, startTransition] = useTransition();

  function save(next: boolean) {
    setError(null);
    setOn(next);
    startTransition(async () => {
      const form = new FormData();
      form.set("on", String(next));
      const res = await callAction(() => action(null, form));
      if (res?.error) {
        setOn(!next);
        setError(res.error);
      }
    });
  }

  const k = asking ? "on" : "off";
  return (
    <div className="flex flex-col items-end gap-1">
      <Switch
        aria-label={t("settings.holidayMode")}
        checked={on}
        disabled={pending}
        onCheckedChange={(next) => setAsking(next)}
      />
      {error && (
        <p role="alert" className="text-xs font-semibold text-danger">
          {t.message(error)}
        </p>
      )}
      {asking !== null && (
        <ConfirmDialog
          title={t(`settings.holidayModeSwitch.${k}Title`)}
          description={t(`settings.holidayModeSwitch.${k}Text`)}
          confirmLabel={t(`settings.holidayModeSwitch.${k}Confirm`)}
          onConfirm={() => save(asking)}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}
