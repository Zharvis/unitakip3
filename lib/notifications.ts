// Notification kind catalog and inbox/push formatting (ADR 0004 & ADR 0005).
// Client-safe and Module-agnostic: the Module registry (modules/registry.ts) composes Core kinds
// and every Module's kinds into one catalog via `notificationCatalog`.
import type { I18n, MessageKey } from "@/lib/i18n/core";
import { kindMatchesShell, type NotificationKindMeta, type Shell } from "@/lib/module-manifest";

/** Arbitrary JSON parameters stored on a Notification row. */
export type NotificationParams = Record<string, unknown>;

/** Rendered text for one Notification row in the in-app inbox. */
export type NotificationInboxCopy = {
  title: string;
  body?: string;
};

/** Formats a stored Notification's parameters into inbox copy in the viewer's current UI language. */
export type NotificationRenderer = (params: NotificationParams, i18n: I18n) => NotificationInboxCopy;

/** One source (the Core or a Module) contributing Notification kinds to the catalog. */
export type NotificationSource = {
  id: string;
  label: MessageKey;
  /** Declared kinds, under the same field name as a Module manifest's. */
  notifications: readonly NotificationKindMeta[];
  renderers: Record<string, NotificationRenderer>;
};

/** One registered Notification kind with its owning Module metadata. */
export type RegisteredNotificationKind = NotificationKindMeta & {
  module: string;
  moduleLabel: MessageKey;
};

/** One Module's group of Notification kinds for a shell (e.g. for notification settings). */
export type NotificationModuleGroup = {
  id: string;
  label: MessageKey;
  kinds: readonly RegisteredNotificationKind[];
};

/** Serialisable inbox row handed from a Server Component to the shared inbox UI. */
export type InboxItemView = {
  id: number;
  title: string;
  body?: string;
  link: string;
  createdAt: string;
  isRead: boolean;
  isSettled: boolean;
  /** An Announcement's Notification (`announcement_posted`). */
  isAnnouncement: boolean;
};

/** One stored per-kind push preference override row. */
export type NotificationPreferenceOverride = {
  module: string;
  kind: string;
  push_enabled: boolean;
};

/** Serialisable kind preference handed from a Server Component to the notification settings UI. */
export type NotificationSettingKindView = {
  module: string;
  kind: string;
  label: string;
  description: string;
  pushEnabled: boolean;
  defaultPushEnabled: boolean;
};

/** One Module's group of kind preferences for the notification settings UI. */
export type NotificationSettingGroupView = {
  id: string;
  label: string;
  kinds: readonly NotificationSettingKindView[];
};

/** What decides which of a shell's kinds a User can receive. */
export type NotificationViewer = {
  facilityAdmin?: boolean;
  /** The ids of the Modules a Guest has Module access to; without it a Guest receives nothing. */
  moduleAccess?: readonly string[];
};

/** Minimum interval between focus/visibility-triggered unread-count refreshes (30s). */
export const UNREAD_REFRESH_MIN_INTERVAL_MS = 30_000;

/** Window event dispatched by inbox mutations so the bell refreshes immediately. */
export const NOTIFICATIONS_CHANGED_EVENT = "unitakip:notifications-changed";

/** Dispatches a client-side event telling the bell to refresh its unread count now. */
export function notifyNotificationsChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED_EVENT));
  }
}

/**
 * Formats an unread count for the bell's badge: returns null at 0 (hide badge), exact numbers up
 * to 99, and `"99+"` above 99.
 */
export function formatUnreadBadge(count: number): string | null {
  if (count <= 0) return null;
  if (count > 99) return "99+";
  return String(count);
}

/** Returns true when enough time has passed since `lastFetchedAt` to refresh on focus/visibility. */
export function shouldRefreshUnread(
  lastFetchedAt: number,
  now: number,
  minIntervalMs = UNREAD_REFRESH_MIN_INTERVAL_MS,
): boolean {
  return now - lastFetchedAt >= minIntervalMs;
}

/** Core Notification kind emitted whenever Staff post an Announcement (ADR 0006). */
export const ANNOUNCEMENT_POSTED_KIND = {
  id: "announcement_posted",
  shell: ["staff", "student"] as const,
  label: "announcements.notification.label",
  description: "announcements.notification.description",
  pushEnabled: true,
  pushTitle: "announcements.notification.pushTitle",
  pushBody: "announcements.notification.pushBody",
} as const satisfies NotificationKindMeta;

/**
 * Core Notification kind telling a Facility's admins that a User entered the Facility code and
 * waits for approval; settled once that User is approved, leaves or is removed.
 */
export const USER_WAITING_KIND = {
  id: "user_waiting",
  shell: "staff",
  adminOnly: true,
  label: "admin.waitingNotification.label",
  description: "admin.waitingNotification.description",
  pushEnabled: true,
  pushTitle: "admin.waitingNotification.pushTitle",
  pushBody: "admin.waitingNotification.pushBody",
} as const satisfies NotificationKindMeta;

/** Settle key of a User's waiting Notification, shared with the settling trigger on `profiles`. */
export const userWaitingSettleKey = (userId: string) => `user-waiting:${userId}`;

/** Where admins approve waiting Users. */
export const USER_WAITING_LINK = "/administration/users";

function strParam(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Core's own Notification kinds (ADR 0005 & ADR 0006). */
export const coreNotifications: NotificationSource = {
  id: "core",
  label: "inbox.coreModule",
  notifications: [ANNOUNCEMENT_POSTED_KIND, USER_WAITING_KIND],
  renderers: {
    [ANNOUNCEMENT_POSTED_KIND.id](params, { t }) {
      const announcementTitle = strParam(params.title);
      const groupName = strParam(params.groupName);
      const groupKind = params.groupKind === "club" ? "club" : "group";

      const title = groupName
        ? groupKind === "club"
          ? t("announcements.notification.inboxTitleClub", { name: groupName })
          : t("announcements.notification.inboxTitleGroup", { name: groupName })
        : t("announcements.notification.inboxTitle");

      return announcementTitle ? { title, body: announcementTitle } : { title };
    },

    [USER_WAITING_KIND.id](params, { t }) {
      const who = strParam(params.name) || strParam(params.email);
      return {
        title: t("admin.waitingNotification.inboxTitle"),
        body: who
          ? t("admin.waitingNotification.inboxBody", { name: who })
          : t("admin.waitingNotification.pushBody"),
      };
    },
  },
};

export const notificationKindKey = (module: string, kind: string) => `${module}:${kind}`;

/** Indexes a User's saved per-kind preference overrides by `(module, kind)`. */
export function buildPreferenceMap(
  overrides: readonly NotificationPreferenceOverride[],
): Map<string, boolean> {
  const map = new Map<string, boolean>();
  for (const row of overrides) {
    map.set(notificationKindKey(row.module, row.kind), row.push_enabled);
  }
  return map;
}

/**
 * Resolves a User's effective Web Push preference for a Notification kind: saved override when
 * present, otherwise the kind's declared manifest default.
 */
export function effectivePushEnabled(
  kind: Pick<RegisteredNotificationKind, "module" | "id" | "pushEnabled">,
  overrides: ReadonlyMap<string, boolean>,
): boolean {
  return overrides.get(notificationKindKey(kind.module, kind.id)) ?? kind.pushEnabled;
}

/**
 * Builds the Module-grouped list of per-kind push toggles for notification settings, holding only the
 * kinds `viewer` can receive in `shell` (see `byModule`) and resolving each kind's initial value from
 * the User's overrides or the kind's manifest default.
 */
export function buildNotificationSettingsGroups(
  catalog: NotificationCatalog,
  shell: Shell,
  overrides: readonly NotificationPreferenceOverride[],
  i18n: I18n,
  viewer: NotificationViewer = {},
): NotificationSettingGroupView[] {
  const prefMap = buildPreferenceMap(overrides);
  return catalog.byModule(shell, viewer).map((group) => ({
    id: group.id,
    label: i18n.t(group.label),
    kinds: group.kinds.map((kind) => ({
      module: kind.module,
      kind: kind.id,
      label: i18n.t(kind.label),
      description: i18n.t(kind.description),
      pushEnabled: effectivePushEnabled(kind, prefMap),
      defaultPushEnabled: kind.pushEnabled,
    })),
  }));
}

const kindKey = notificationKindKey;

function asParams(value: unknown): NotificationParams {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as NotificationParams)
    : {};
}

export type NotificationCatalog = ReturnType<typeof notificationCatalog>;

/** Renders personal-data-free Web Push title and body from a kind's manifest keys (never uses params). */
export function formatPushCopy(
  kindMeta: Pick<NotificationKindMeta, "pushTitle" | "pushBody">,
  i18n: I18n,
): { title: string; body: string } {
  return {
    title: i18n.t(kindMeta.pushTitle),
    body: i18n.t(kindMeta.pushBody),
  };
}

/**
 * Composes the Core's Notification kinds and every Module's kinds (in registry order) into one
 * catalog. Fails loudly if a Module declares duplicate kind ids, omits a renderer for a declared
 * kind, or registers a renderer for an undeclared kind.
 */
export function notificationCatalog(core: NotificationSource, modules: readonly NotificationSource[]) {
  const sources = [core, ...modules];
  const all: RegisteredNotificationKind[] = [];
  const byKey = new Map<string, { meta: RegisteredNotificationKind; render: NotificationRenderer }>();

  for (const source of sources) {
    const declared = new Set<string>();
    for (const meta of source.notifications) {
      if (declared.has(meta.id)) {
        throw new Error(`Duplicate Notification kind "${meta.id}" in "${source.id}".`);
      }
      const render = source.renderers[meta.id];
      if (!render) {
        throw new Error(`Notification kind "${source.id}:${meta.id}" is missing an inbox renderer.`);
      }
      declared.add(meta.id);
      const registered: RegisteredNotificationKind = {
        ...meta,
        module: source.id,
        moduleLabel: source.label,
      };
      all.push(registered);
      byKey.set(kindKey(source.id, meta.id), { meta: registered, render });
    }
    for (const rendererId of Object.keys(source.renderers)) {
      if (!declared.has(rendererId)) {
        throw new Error(`Renderer registered for undeclared Notification kind "${source.id}:${rendererId}".`);
      }
    }
  }

  return {
    /** Every registered kind, Core first then Modules in registry order. */
    all: all as readonly RegisteredNotificationKind[],

    /** Registered kinds targeting `shell`, in registry order. */
    forShell(shell: Shell): readonly RegisteredNotificationKind[] {
      return all.filter((k) => kindMatchesShell(k.shell, shell));
    },

    /**
     * Registered kinds targeting `shell`, grouped by owning Module (omitting empty Modules); the
     * `adminOnly` ones only for a Facility admin, and for a Guest only the Modules they have access to.
     */
    byModule(shell: Shell, { facilityAdmin = false, moduleAccess = [] }: NotificationViewer = {}): readonly NotificationModuleGroup[] {
      const groups: NotificationModuleGroup[] = [];
      for (const source of sources) {
        if (shell === "guest" && !moduleAccess.includes(source.id)) continue;
        const kinds = all.filter(
          (k) => k.module === source.id && kindMatchesShell(k.shell, shell) && (facilityAdmin || !k.adminOnly),
        );
        if (kinds.length > 0) {
          groups.push({ id: source.id, label: source.label, kinds });
        }
      }
      return groups;
    },

    /** Looks up a kind's metadata by `(module, kind)`, or undefined if unknown. */
    get(module: string, kind: string): RegisteredNotificationKind | undefined {
      return byKey.get(kindKey(module, kind))?.meta;
    },

    /** Renders a stored Notification row for the inbox in the viewer's current UI language. */
    formatInbox(
      item: { module: string; kind: string; params: unknown },
      i18n: I18n,
    ): NotificationInboxCopy {
      const entry = byKey.get(kindKey(item.module, item.kind));
      if (!entry) return { title: i18n.t("inbox.unknownNotification") };
      return entry.render(asParams(item.params), i18n);
    },

    /**
     * Renders personal-data-free Web Push copy from the kind's manifest keys (never uses params).
     * Returns null if the kind is unknown.
     */
    formatPush(module: string, kind: string, i18n: I18n): { title: string; body: string } | null {
      const entry = byKey.get(kindKey(module, kind));
      if (!entry) return null;
      return formatPushCopy(entry.meta, i18n);
    },
  };
}
