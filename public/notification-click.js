self.addEventListener('notificationclick', (event) => {
  const id = event.notification.data && event.notification.data.gosId;
  event.notification.close();
  if (!id) return;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const open = windows[0];
      if (!open) return self.clients.openWindow('/#gos-open=' + encodeURIComponent(id));
      open.postMessage({ type: 'gos-open-notification', id });
      return open.focus();
    }),
  );
});
