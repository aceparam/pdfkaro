// Takes PDFkaro's service worker back off visitors' devices (add-offline-support), in a build made with
// PDFKARO_OFFLINE=remove. A missing sw.js would leave the old one running, so turning offline support off needs this file.
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith('pdfkaro-')) await caches.delete(name);
      await self.registration.unregister();
    })(),
  );
});
