// Cloudflare Pages Function: inoltra /api/* al backend su Render, sullo stesso dominio del sito.
// Così il frontend continua a usare indirizzi relativi (/api/...) e non servono modifiche al codice.
// Variabile da impostare in Cloudflare Pages: BACKEND_ORIGIN = https://<servizio>.onrender.com
export async function onRequest({ request, env }) {
  const origin = String(env.BACKEND_ORIGIN || "").replace(/\/+$/, "");
  if (!origin) return new Response("BACKEND_ORIGIN non configurato", { status: 500 });
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", "https");
  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  const res = await fetch(origin + url.pathname + url.search, init);
  return new Response(res.body, res);
}
