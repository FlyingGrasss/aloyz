// Push alerts only. No fetch handler, so pages are never served from a cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Show the generic alert below.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Aloyz", {
      body: data.body || "Yeni mesajınız var.",
      icon: "/Aloyz.png",
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/dashboard" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : `${self.location.origin}/dashboard`;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).pathname.startsWith("/dashboard"));
      if (open) {
        try {
          const page = await open.navigate(url);
          if (page) return await page.focus();
        } catch {
          // Fall through to a new window.
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
