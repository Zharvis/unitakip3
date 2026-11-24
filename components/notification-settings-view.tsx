"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, Bell, BellOff } from "lucide-react";
import type { ActionState } from "@/lib/action";
import type { Message } from "@/lib/i18n/core";
import { useI18n } from "@/lib/i18n/client";
import { useInstallMode } from "@/lib/install-prompt";
import {
  notificationKindKey,
  type NotificationSettingGroupView,
} from "@/lib/notifications";
import {
  getCurrentPushSubscription,
  getNotificationPermission,
  isPushSupported,
  subscribeCurrentDevice,
  unsubscribeCurrentDevice,
} from "@/lib/push-client";
import { Card, Empty, Notice, backLink, btn } from "@/components/ui";

type DeviceState = "checking" | "unsupported" | "denied" | "enabled" | "disabled";

type Props = {
  backHref: "/inbox" | "/me/inbox";
  vapidPublicKey: string | null;
  groups: readonly NotificationSettingGroupView[];
  onSaveSubscription: (input: {
    endpoint: string;
    p256dh: string;
    auth: string;
    locale: string;
  }) => Promise<ActionState>;
  onDeleteSubscription: (endpoint: string) => Promise<ActionState>;
  onCheckSubscription: (endpoint: string) => Promise<boolean>;
  onTogglePreference: (input: {
    module: string;
    kind: string;
    pushEnabled: boolean;
  }) => Promise<ActionState>;
};

export function NotificationSettingsView({
  backHref,
  vapidPublicKey,
  groups,
  onSaveSubscription,
  onDeleteSubscription,
  onCheckSubscription,
  onTogglePreference,
}: Props) {
  const { t, locale } = useI18n();
  const installMode = useInstallMode();

  const [deviceState, setDeviceState] = useState<DeviceState>("checking");
  const [dismissed, setDismissed] = useState(false);
  const [deviceError, setDeviceError] = useState<Message | null>(null);
  const [devicePending, startDeviceTransition] = useTransition();

  const [prefValues, setPrefValues] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const group of groups) {
      for (const kind of group.kinds) {
        initial[notificationKindKey(kind.module, kind.kind)] = kind.pushEnabled;
      }
    }
    return initial;
  });
  const [prefError, setPrefError] = useState<Message | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  useEffect(() => {
    if (!vapidPublicKey || installMode === "ios") return;
    let cancelled = false;

    async function inspectDevice() {
      if (!isPushSupported()) {
        if (!cancelled) setDeviceState("unsupported");
        return;
      }
      if (getNotificationPermission() === "denied") {
        if (!cancelled) setDeviceState("denied");
        return;
      }
      try {
        const sub = await getCurrentPushSubscription();
        if (!sub) {
          if (!cancelled) setDeviceState("disabled");
          return;
        }
        const owned = await onCheckSubscription(sub.endpoint);
        if (!cancelled) setDeviceState(owned ? "enabled" : "disabled");
      } catch {
        if (!cancelled) setDeviceState("disabled");
      }
    }

    void inspectDevice();
    return () => {
      cancelled = true;
    };
  }, [vapidPublicKey, installMode, onCheckSubscription]);

  function formatError(err: Message | null): string | null {
    if (!err) return null;
    return "text" in err ? err.text : t(err.key, err.values);
  }

  function handleEnablePush() {
    if (!vapidPublicKey) return;
    setDeviceError(null);
    setDismissed(false);
    startDeviceTransition(async () => {
      try {
        const result = await subscribeCurrentDevice(vapidPublicKey);
        if (result.status === "unsupported") {
          setDeviceState("unsupported");
          return;
        }
        if (result.status === "denied") {
          setDeviceState("denied");
          return;
        }
        if (result.status === "dismissed") {
          setDismissed(true);
          return;
        }
        const res = await onSaveSubscription({
          ...result.subscription,
          locale,
        });
        if (res?.error) {
          setDeviceError(res.error);
          return;
        }
        setDeviceState("enabled");
      } catch {
        setDeviceError({ key: "errors.generic" });
      }
    });
  }

  function handleDisablePush() {
    setDeviceError(null);
    setDismissed(false);
    startDeviceTransition(async () => {
      try {
        const endpoint = await unsubscribeCurrentDevice();
        if (endpoint) {
          const res = await onDeleteSubscription(endpoint);
          if (res?.error) {
            setDeviceError(res.error);
            return;
          }
        }
        setDeviceState("disabled");
      } catch {
        setDeviceError({ key: "errors.generic" });
      }
    });
  }

  async function handleToggleKind(module: string, kind: string) {
    const key = notificationKindKey(module, kind);
    const prev = prefValues[key] ?? true;
    const next = !prev;
    setPrefError(null);
    setPrefValues((current) => ({ ...current, [key]: next }));
    setSavingKey(key);
    try {
      const res = await onTogglePreference({ module, kind, pushEnabled: next });
      if (res?.error) {
        setPrefValues((current) => ({ ...current, [key]: prev }));
        setPrefError(res.error);
      }
    } catch {
      setPrefValues((current) => ({ ...current, [key]: prev }));
      setPrefError({ key: "errors.generic" });
    } finally {
      setSavingKey(null);
    }
  }

  const deviceErrorText = formatError(deviceError);
  const prefErrorText = formatError(prefError);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link href={backHref} className={backLink}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {t("inbox.settings.backToInbox")}
        </Link>
      </div>

      {/* "This device" card: current browser Web Push opt-in/opt-out only. */}
      <Card title={t("inbox.settings.deviceTitle")}>
        <p className="mb-3 text-sm text-mute">{t("inbox.settings.deviceDescription")}</p>

        {installMode === "ios" ? (
          <Notice tone="amber">{t("inbox.settings.iosHint")}</Notice>
        ) : !vapidPublicKey ? (
          <Notice tone="amber">{t("inbox.settings.unconfigured")}</Notice>
        ) : deviceState === "unsupported" ? (
          <Notice tone="amber">{t("inbox.settings.unsupported")}</Notice>
        ) : deviceState === "denied" ? (
          <Notice tone="red">{t("inbox.settings.permissionDenied")}</Notice>
        ) : deviceState === "checking" ? (
          <p className="text-sm text-mute">{t("inbox.settings.checking")}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-ink">
                {deviceState === "enabled"
                  ? t("inbox.settings.pushEnabled")
                  : t("inbox.settings.pushDisabled")}
              </p>
              {deviceState === "enabled" ? (
                <button
                  type="button"
                  disabled={devicePending}
                  onClick={handleDisablePush}
                  className={btn.secondary}
                >
                  <BellOff aria-hidden />
                  {t("inbox.settings.disablePush")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={devicePending}
                  onClick={handleEnablePush}
                  className={btn.primary}
                >
                  <Bell aria-hidden />
                  {t("inbox.settings.enablePush")}
                </button>
              )}
            </div>
            {dismissed && <Notice tone="amber">{t("inbox.settings.permissionDismissed")}</Notice>}
            {deviceErrorText && <Notice tone="red">{deviceErrorText}</Notice>}
          </div>
        )}
      </Card>

      {/* Per-kind push toggles card: role-filtered, grouped by Module. */}
      <Card title={t("inbox.settings.kindsTitle")}>
        <p className="mb-4 text-sm text-mute">{t("inbox.settings.kindsNote")}</p>
        {prefErrorText && (
          <div className="mb-4">
            <Notice tone="red">{prefErrorText}</Notice>
          </div>
        )}

        {groups.length === 0 ? (
          <Empty>{t("inbox.settings.noKinds")}</Empty>
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map((group) => (
              <div key={group.id} className="flex flex-col gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-mute">
                  {group.label}
                </h3>
                <ul className="divide-y divide-line rounded-2xl border border-line">
                  {group.kinds.map((kind) => {
                    const key = notificationKindKey(kind.module, kind.kind);
                    const checked = prefValues[key] ?? kind.pushEnabled;
                    const busy = savingKey === key;
                    return (
                      <li
                        key={key}
                        className="flex items-center justify-between gap-4 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">{kind.label}</p>
                          <p className="text-sm text-mute">{kind.description}</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          aria-label={kind.label}
                          disabled={busy}
                          onClick={() => void handleToggleKind(kind.module, kind.kind)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                            checked ? "bg-pine" : "bg-sunken"
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`inline-block size-4 rounded-full bg-surface shadow-sm transition-transform ${
                              checked ? "translate-x-6 rtl:-translate-x-6" : "translate-x-1 rtl:-translate-x-1"
                            }`}
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
