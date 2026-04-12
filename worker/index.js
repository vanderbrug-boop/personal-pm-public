// @ts-nocheck
// Push notification handlers for the service worker
// Bundled into the generated SW by @ducanh2912/next-pwa

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let data;
  try {
    data = event.data.json();
  } catch (_e) {
    data = { title: "Personal PM", body: event.data.text() };
  }

  const title = data.title || "Personal PM";
  const options = {
    body: data.body || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: data.tag || "pm-default",
    data: { url: data.url || "/" },
    renotify: true,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (let i = 0; i < clients.length; i++) {
          const client = clients[i];
          if (client.url.includes(self.location.origin) && "focus" in client) {
            client.focus();
            return;
          }
        }
        return self.clients.openWindow(url);
      })
  );
});
