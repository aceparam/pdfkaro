// Starts the service worker (add-offline-support) once the page has loaded, and names the site files this page already
// fetched, so they are kept as well: at the start, and again when a new build's worker, with an empty store, takes over.
// Only addresses of the site's own files are sent, and only to that worker.
if ('serviceWorker' in navigator) {
  const address = document.currentScript.src;
  const name = async () => {
    const { active } = await navigator.serviceWorker.ready;
    const own = [location.origin + location.pathname, ...performance.getEntriesByType('resource').map((each) => each.name)];
    active?.postMessage([...new Set(own)].filter((each) => each.startsWith(location.origin + '/')).slice(0, 500));
  };
  const start = async () => {
    try {
      navigator.serviceWorker.addEventListener('controllerchange', () => void name().catch(() => {}));
      await navigator.serviceWorker.register(new URL('sw.js', address));
      await name();
    } catch {
      // Without it the site works as before, with a connection.
    }
  };
  if (document.readyState === 'complete') start();
  else addEventListener('load', start, { once: true });
}
