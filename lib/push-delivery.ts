// Web Push delivery engine for Core Notifications (ADR 0005).
// Sends personal-data-free push payloads rendered in each device subscription's stored locale,
// respecting per-kind push preferences and cleaning up expired (404/410) subscriptions.
import "server-only";
import { after } from "next/server";
import { sendNotification as sendWebPush } from "web-push";
import type { Tables } from "@/lib/database.types";
import {
  defaultLocale as configDefaultLocale,
  fallbackChain as configFallbackChain,
  isLocale as configIsLocale,
  localeSettings as configLocaleSettings,
  locales as configLocales,
  type LocaleSettings,
  type Registry,
} from "@/lib/i18n/config";
import { createI18n, type I18n, type Messages } from "@/lib/i18n/core";
import { discoverLocales } from "@/lib/i18n/discover";
import type { NotificationKindMeta } from "@/lib/module-manifest";
import { effectivePushEnabled, notificationKindKey } from "@/lib/notifications";
import type { Supabase } from "@/lib/supabase";
import { createAdminClient } from "@/utils/supabase/admin";

/** Minimal push metadata needed from a Notification kind's manifest entry. */
export type PushKindMeta = Pick<NotificationKindMeta, "pushEnabled" | "pushTitle" | "pushBody">;

/** Personal-data-free JSON payload delivered to `/sw.js`. */
export type PushPayload = {
  title: string;
  body: string;
  link: string;
};

/** Stored browser push subscription fields needed to deliver one Web Push message. */
export type PushSubscriptionTarget = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** Normalized outcome of a single outbound Web Push attempt. */
export type PushSendOutcome = "ok" | "gone" | "error";

/** Narrow boundary interface around outbound Web Push HTTP delivery (default: `web-push`). */
export type PushTransport = {
  sendPush(subscription: PushSubscriptionTarget, payload: PushPayload): Promise<PushSendOutcome>;
};

/** Runtime server-only VAPID credentials required for outbound Web Push. */
export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

/** Schedules an asynchronous post-response task (defaults to Next.js `after()`). */
export type PushScheduler = (task: () => Promise<void>) => void;

export type DeliverPushOptions = {
  /** Injectable service-role client (for tests); defaults to runtime `SUPABASE_SECRET_KEY`. */
  supabase?: Supabase;
  /** Injectable push transport (for tests); defaults to `web-push` when VAPID is configured. */
  transport?: PushTransport;
};

const WEB_PUSH_TIMEOUT_MS = 10_000;

/**
 * Reads `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` from runtime environment
 * variables. Returns null when any value is missing or blank so push delivery is a clean no-op.
 */
export function getVapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/** Default production `PushTransport` backed by the `web-push` package. */
export function createWebPushTransport(vapid: VapidConfig): PushTransport {
  return {
    async sendPush(subscription, payload) {
      try {
        await sendWebPush(
          {
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          JSON.stringify(payload),
          {
            vapidDetails: {
              subject: vapid.subject,
              publicKey: vapid.publicKey,
              privateKey: vapid.privateKey,
            },
            timeout: WEB_PUSH_TIMEOUT_MS,
          },
        );
        return "ok";
      } catch (error) {
        const statusCode =
          error && typeof error === "object" && "statusCode" in error
            ? Number((error as { statusCode?: unknown }).statusCode)
            : undefined;
        if (statusCode === 404 || statusCode === 410) {
          return "gone";
        }
        console.error("[push] Web Push delivery failed:", error);
        return "error";
      }
    },
  };
}

/**
 * Schedules `task` asynchronously via Next.js `after()` so calling Server Actions finish without
 * waiting on external push services. Falls back to running inline outside a Next.js request scope
 * (such as Vitest integration tests or standalone scripts).
 */
export async function schedulePushTask(
  task: () => Promise<void>,
  scheduler: PushScheduler = after,
): Promise<void> {
  const safeTask = async () => {
    try {
      await task();
    } catch (error) {
      console.error("[push] Unexpected error during push delivery:", error);
    }
  };

  try {
    scheduler(safeTask);
  } catch {
    await safeTask();
  }
}

// ── Locale loading (works in both Next.js runtime and plain Vitest Node) ────

const BASE_LOCALE_SETTINGS: Omit<LocaleSettings, "code" | "name"> = {
  dir: "ltr",
  dateFormat: "YYYY-MM-DD",
  datePlaceholder: "",
  timeFormat: "HH:mm",
  timePlaceholder: "",
  weekStart: 1,
  workdays: [1, 2, 3, 4, 5],
};

let discoveredRegistry: Registry | null = null;
const localeI18nCache = new Map<string, Promise<I18n>>();

function getRuntimeRegistry(): Registry | null {
  if (configLocales.length > 0) return null;
  if (!discoveredRegistry) {
    discoveredRegistry = discoverLocales();
  }
  return discoveredRegistry;
}

function resolveLocaleChain(code: string): { resolved: string; chain: string[]; settings: LocaleSettings } {
  const runtime = getRuntimeRegistry();
  if (!runtime) {
    const resolved = configIsLocale(code) ? code : configDefaultLocale;
    return {
      resolved,
      chain: configFallbackChain(resolved),
      settings: configLocaleSettings(resolved),
    };
  }

  const isKnown = (c: string | undefined): c is string =>
    c !== undefined && Object.hasOwn(runtime.locales, c);
  const resolved = isKnown(code) ? code : runtime.defaultLocale;
  const chain: string[] = [];
  for (let c: string | undefined = resolved; c && isKnown(c) && !chain.includes(c); ) {
    chain.push(c);
    c = runtime.locales[c].fallback ?? (c === runtime.defaultLocale ? undefined : runtime.defaultLocale);
  }
  if (!chain.includes(runtime.defaultLocale)) chain.push(runtime.defaultLocale);

  const merged = Object.assign(
    {},
    BASE_LOCALE_SETTINGS,
    ...chain.slice().reverse().map((c) => runtime.locales[c]),
  );
  delete (merged as { fallback?: string }).fallback;
  const own = runtime.locales[resolved] ?? {};
  if (!merged.datePlaceholder || (own.dateFormat && !own.datePlaceholder)) merged.datePlaceholder = merged.dateFormat;
  if (!merged.timePlaceholder || (own.timeFormat && !own.timePlaceholder)) merged.timePlaceholder = merged.timeFormat;

  return { resolved, chain, settings: { ...merged, code: resolved } };
}

function deepMergeMessages(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] = typeof v === "object" && typeof b === "object" ? deepMergeMessages(b, v) : v;
  }
  return out;
}

async function readLocaleMessages(code: string): Promise<Messages> {
  try {
    return (await import(`../locales/${code}/messages.json`)).default as Messages;
  } catch {
    return {};
  }
}

async function loadI18nForLocale(code: string): Promise<I18n> {
  const { resolved, chain, settings } = resolveLocaleChain(code);
  let cached = localeI18nCache.get(resolved);
  if (!cached) {
    cached = Promise.all(chain.slice().reverse().map(readLocaleMessages)).then((layers) =>
      createI18n(settings, layers.reduce(deepMergeMessages, {})),
    );
    localeI18nCache.set(resolved, cached);
  }
  return cached;
}

// ── Outbound delivery engine ─────────────────────────────────

type NotificationDeliveryRow = Pick<Tables<"notifications">, "user_id" | "module" | "kind" | "link">;

/**
 * Delivers Web Push notifications for a batch of newly created `notifications` rows.
 * - No-ops cleanly when no transport is injected and VAPID env vars are unconfigured.
 * - Skips recipients whose effective push preference for `(module, kind)` is disabled.
 * - Renders each push payload in the target device subscription's stored `locale` using only the
 *   kind's personal-data-free push title/body and relative `link` (never `params`).
 * - Immediately deletes expired (`"gone"`, HTTP 404/410) `push_subscriptions` rows.
 * - Logs transient errors without throwing or aborting delivery to other devices or recipients.
 */
export async function deliverPushForNotifications(
  rows: readonly NotificationDeliveryRow[],
  resolveKind: (module: string, kind: string) => PushKindMeta | undefined,
  options?: DeliverPushOptions,
): Promise<void> {
  if (rows.length === 0) return;

  const transport = options?.transport ?? (() => {
    const vapid = getVapidConfig();
    return vapid ? createWebPushTransport(vapid) : null;
  })();
  if (!transport) return;

  const eligible: Array<{ row: NotificationDeliveryRow; kindMeta: PushKindMeta }> = [];
  for (const row of rows) {
    const kindMeta = resolveKind(row.module, row.kind);
    if (kindMeta) eligible.push({ row, kindMeta });
  }
  if (eligible.length === 0) return;

  const db = options?.supabase ?? createAdminClient();
  const userIds = [...new Set(eligible.map((item) => item.row.user_id))];

  const [prefsRes, subsRes] = await Promise.all([
    db
      .from("notification_preferences")
      .select("user_id, module, kind, push_enabled")
      .in("user_id", userIds),
    db
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth, locale")
      .in("user_id", userIds),
  ]);

  if (prefsRes.error) {
    console.error("[push] Failed to load notification preferences:", prefsRes.error);
    return;
  }
  if (subsRes.error) {
    console.error("[push] Failed to load push subscriptions:", subsRes.error);
    return;
  }

  const subscriptions = subsRes.data;
  if (subscriptions.length === 0) return;

  const prefsByUser = new Map<string, Map<string, boolean>>();
  for (const pref of prefsRes.data) {
    let userPrefs = prefsByUser.get(pref.user_id);
    if (!userPrefs) {
      userPrefs = new Map<string, boolean>();
      prefsByUser.set(pref.user_id, userPrefs);
    }
    userPrefs.set(notificationKindKey(pref.module, pref.kind), pref.push_enabled);
  }

  const subsByUser = new Map<string, typeof subscriptions>();
  for (const sub of subscriptions) {
    const list = subsByUser.get(sub.user_id);
    if (list) list.push(sub);
    else subsByUser.set(sub.user_id, [sub]);
  }

  const deletedSubIds = new Set<number>();
  const deliveries: Promise<void>[] = [];

  for (const { row, kindMeta } of eligible) {
    const userPrefs = prefsByUser.get(row.user_id) ?? new Map<string, boolean>();
    const enabled = effectivePushEnabled(
      { module: row.module, id: row.kind, pushEnabled: kindMeta.pushEnabled },
      userPrefs,
    );
    if (!enabled) continue;

    const userSubs = subsByUser.get(row.user_id);
    if (!userSubs || userSubs.length === 0) continue;

    for (const sub of userSubs) {
      deliveries.push(
        (async () => {
          const i18n = await loadI18nForLocale(sub.locale);
          const payload: PushPayload = {
            title: i18n.t(kindMeta.pushTitle),
            body: i18n.t(kindMeta.pushBody),
            link: row.link,
          };

          let outcome: PushSendOutcome;
          try {
            outcome = await transport.sendPush(
              { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
              payload,
            );
          } catch (error) {
            console.error("[push] Push transport threw unexpectedly:", error);
            return;
          }

          if (outcome === "gone") {
            if (!deletedSubIds.has(sub.id)) {
              deletedSubIds.add(sub.id);
              const { error } = await db.from("push_subscriptions").delete().eq("id", sub.id);
              if (error) {
                console.error("[push] Failed to delete expired push subscription:", error);
              }
            }
          } else if (outcome === "error") {
            console.error(`[push] Transient push error for subscription ${sub.id}`);
          }
        })(),
      );
    }
  }

  await Promise.allSettled(deliveries);
}
