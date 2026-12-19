// Minimal Web Push service worker (ADR 0005).
// Handles only `push` (always displays a visible notification — never silent push, per iOS Safari)
// and `notificationclick` (focuses an open window at the target link or opens a new one).
// No offline caching of pages or assets.

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch {
      payload = { body: event.data.text() };
    }
  }

  // The app's name, APP_NAME in lib/app-name.ts (a test keeps the two equal).
  const title = typeof payload.title === "string" && payload.title.trim() ? payload.title : "uniyurt";
  const body = typeof payload.body === "string" ? payload.body : "";
  const link = typeof payload.link === "string" && payload.link.startsWith("/") ? payload.link : "/";

  const tasks = [
    self.registration.showNotification(title, {
      body,
      icon: "/web-app-manifest-192x192.png",
      badge: "/web-app-manifest-192x192.png",
      data: { link },
    }),
  ];

  const unreadCount = payload.unreadCount;
  if (typeof unreadCount === "number" && Number.isInteger(unreadCount) && unreadCount >= 0) {
    if (unreadCount > 0 && typeof self.navigator?.setAppBadge === "function") {
      tasks.push(Promise.resolve().then(() => self.navigator.setAppBadge(unreadCount)).catch(() => {}));
    } else if (unreadCount === 0 && typeof self.navigator?.clearAppBadge === "function") {
      tasks.push(Promise.resolve().then(() => self.navigator.clearAppBadge()).catch(() => {}));
    }
  }

  event.waitUntil(Promise.all(tasks));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const rawLink = event.notification.data && event.notification.data.link;
  const link = typeof rawLink === "string" && rawLink.startsWith("/") ? rawLink : "/";
  const targetUrl = new URL(link, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windowClients) => {
      for (const client of windowClients) {
        if (new URL(client.url).origin === self.location.origin) {
          let targetClient = client;
          if ("navigate" in client) {
            try {
              const navigated = await client.navigate(targetUrl);
              if (!navigated) continue;
              targetClient = navigated;
            } catch {
              continue;
            }
          }
          if ("focus" in targetClient) {
            try {
              return await targetClient.focus();
            } catch {
              continue;
            }
          }
          return targetClient;
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
