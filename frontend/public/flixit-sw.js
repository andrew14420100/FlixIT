/* Service worker dismesso.

   La versione precedente intercettava ogni immagine e la restituiva solo dopo
   averla salvata nella sua cache e ripulito fino a 1400 voci: con molti poster
   insieme le richieste si accodavano e le copertine restavano sfocate. Le immagini
   TMDB hanno gia' una cache lunga nel browser, quindi questo file ora cancella la
   vecchia cache e si disinstalla da solo nei browser che lo avevano registrato. */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key.startsWith("flixit-visual-cache-")).map((key) => caches.delete(key)));
    } catch (error) {}
    try {
      await self.registration.unregister();
    } catch (error) {}
  })());
});
