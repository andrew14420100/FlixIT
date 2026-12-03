/*
 * Service worker per lo streaming WebTorrent di Dove Guardarlo.
 *
 * Stessa logica del worker ufficiale (webtorrent/dist/sw.min.js, MIT), che la documentazione
 * permette di sostituire con un'implementazione equivalente ("or have this functionality
 * implemented"). Unica differenza: il worker ufficiale gira ogni richiesta /webtorrent/ a
 * TUTTE le schede del sito e usa la prima risposta, così una scheda senza quel torrent può
 * rispondere 404 al posto di quella che riproduce. Qui la richiesta va prima alla scheda che
 * l'ha fatta e, se serve chiedere a tutte, vince la prima risposta che non è un 404.
 */
let cancelSupported = false

self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()) })

self.addEventListener('fetch', (event) => {
  const { url } = event.request
  const base = self.registration.scope + 'webtorrent/'
  if (!url.startsWith(base)) return
  if (url.startsWith(base + 'keepalive/')) return event.respondWith(new Response())
  if (url.startsWith(base + 'cancel/')) {
    return event.respondWith(new Response(new ReadableStream({ cancel () { cancelSupported = true } })))
  }
  event.respondWith(serve(event))
})

async function targetClients (event) {
  if (event.clientId) {
    const own = await self.clients.get(event.clientId)
    if (own) return [own]
  }
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true })
}

function ask (clients, request) {
  const { url, method, headers, destination } = request
  return new Promise((resolve) => {
    let pending = clients.length
    let fallback = null
    let done = false
    if (!pending) return resolve(null)
    for (const client of clients) {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = ({ data }) => {
        port1.onmessage = null
        pending--
        if (done) { port1.postMessage(false); return }
        if (data && data.status !== 404) { done = true; if (fallback) fallback[1].postMessage(false); return resolve([data, port1]) }
        if (!fallback) fallback = [data, port1]; else port1.postMessage(false)
        if (!pending) { done = true; resolve(fallback) }
      }
      client.postMessage({
        url, method, headers: Object.fromEntries(headers.entries()), scope: self.registration.scope, destination, type: 'webtorrent'
      }, [port2])
    }
  })
}

async function serve (event) {
  const { request } = event
  let answer = await ask(await targetClients(event), request)
  if (answer && answer[0] && answer[0].status === 404 && event.clientId) {
    // La scheda che ha chiesto non conosce il torrent: prova le altre.
    answer[1].postMessage(false)
    answer = await ask(await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), request)
  }
  if (!answer) return new Response('Nessuna scheda serve questo torrent', { status: 404 })
  const [data, port] = answer

  let timer = null
  const cleanup = () => {
    port.postMessage(false)
    clearTimeout(timer)
    port.onmessage = null
  }
  if (data.body !== 'STREAM') {
    cleanup()
    return new Response(data.body, data)
  }
  return new Response(new ReadableStream({
    pull (controller) {
      return new Promise((resolve) => {
        port.onmessage = ({ data: chunk }) => {
          if (chunk) controller.enqueue(chunk)
          else { cleanup(); controller.close() }
          resolve()
        }
        if (!cancelSupported) {
          clearTimeout(timer)
          if (request.destination !== 'document') timer = setTimeout(() => { cleanup(); resolve() }, 5000)
        }
        port.postMessage(true)
      })
    },
    cancel () { cleanup() }
  }), data)
}
