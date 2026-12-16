// @ts-nocheck
/**
 * Trailer ufficiale da YouTube (chiave fornita da TMDB) come sfondo della hero.
 * Usa il lettore incorporato ufficiale di YouTube, muto, senza controlli, adattato a
 * coprire tutto il riquadro. Si usa solo quando non c'è un trailer diretto.
 */
import { useEffect, useRef, useState } from "react";

export const YT_PREFIX = "yt:";

export function isYouTubeKey(value) {
  return typeof value === "string" && value.startsWith(YT_PREFIX) && value.length > YT_PREFIX.length;
}

export function youTubeKey(key) {
  const text = String(key || "").trim();
  return /^[A-Za-z0-9_-]{6,20}$/.test(text) ? YT_PREFIX + text : null;
}

function send(frame, func, args = []) {
  try {
    frame?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  } catch {}
}

export default function YouTubeTrailer({ videoKey, muted = true, playing = true, loop = true, zoom = 1.25, onPlaying, onEnded, onError }) {
  const id = String(videoKey || "").slice(YT_PREFIX.length);
  const boxRef = useRef(null);
  const frameRef = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const startedRef = useRef(false);
  const notifyTimerRef = useRef(0);

  // Dimensioni «cover» 16:9, un po' ingrandite per nascondere titolo e bordi del lettore.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const measure = () => {
      const { width, height } = box.getBoundingClientRect();
      if (!width || !height) return;
      const w = Math.max(width, (height * 16) / 9) * zoom;
      setSize({ w, h: (w * 9) / 16 });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [zoom]);

  // Eventi del lettore: quando parte, quando finisce, errori.
  useEffect(() => {
    startedRef.current = false;
    window.clearTimeout(notifyTimerRef.current);
    notifyTimerRef.current = 0;
    const onMessage = (event) => {
      if (!/youtube(-nocookie)?\.com$/.test(new URL(event.origin || "http://x").hostname)) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      let data = event.data;
      try { if (typeof data === "string") data = JSON.parse(data); } catch { return; }
      const state = data?.info?.playerState ?? (data?.event === "onStateChange" ? data?.info : undefined);
      // Il lettore può essere già partito prima dell'iscrizione: basta vedere il tempo che avanza.
      const advancing = Number(data?.info?.currentTime || 0) > 0.2;
      // Si avvisa a ogni segnale di riproduzione: se il contenitore si è azzerato
      // (per esempio perché la hero ha ricaricato i dati) torna subito visibile.
      if (advancing && state !== 2 && state !== 0) {
        // Tempo che avanza: un fotogramma reale è già sullo schermo.
        window.clearTimeout(notifyTimerRef.current);
        startedRef.current = true;
        onPlaying?.();
      } else if (state === 1 && !startedRef.current && !notifyTimerRef.current) {
        // Solo «in riproduzione»: l'iframe può essere ancora nero. Si lascia
        // alla copertina (che resta sotto) il tempo del primo fotogramma,
        // poi si segnala; se nel frattempo arriva il tempo che avanza, sopra.
        notifyTimerRef.current = window.setTimeout(() => {
          notifyTimerRef.current = 0;
          startedRef.current = true;
          onPlaying?.();
        }, 350);
      } else if (state === 1 && startedRef.current) {
        onPlaying?.();
      }
      if (state === 2 || state === 0) {
        window.clearTimeout(notifyTimerRef.current);
        notifyTimerRef.current = 0;
      }
      if (state === 0 && !loop) onEnded?.();
      if (data?.event === "onError") onError?.(Number(data?.info) || 500);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(notifyTimerRef.current);
      notifyTimerRef.current = 0;
    };
  }, [id, loop, onPlaying, onEnded, onError]);

  useEffect(() => { send(frameRef.current, muted ? "mute" : "unMute"); }, [muted]);
  useEffect(() => { send(frameRef.current, playing ? "playVideo" : "pauseVideo"); }, [playing]);

  if (!id) return null;

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const params = new URLSearchParams({
    autoplay: "1", mute: "1", controls: "0", disablekb: "1", fs: "0", iv_load_policy: "3", modestbranding: "1",
    playsinline: "1", rel: "0", enablejsapi: "1", origin, hl: "it", cc_load_policy: "0",
  });
  if (loop) { params.set("loop", "1"); params.set("playlist", id); }

  const onLoad = () => {
    // Iscrizione agli eventi del lettore e stato iniziale.
    try { frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id, channel: "widget" }), "*"); } catch {}
    send(frameRef.current, "addEventListener", ["onStateChange"]);
    send(frameRef.current, muted ? "mute" : "unMute");
    if (playing) send(frameRef.current, "playVideo");
  };

  return (
    <div ref={boxRef} data-testid="trailer-player" data-source="youtube" style={{ position: "absolute", inset: 0, overflow: "hidden", background: "transparent", pointerEvents: "none" }}>
      {size.w ? (
        <iframe
          ref={frameRef}
          key={id}
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${params.toString()}`}
          title="Trailer"
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          tabIndex={-1}
          aria-hidden="true"
          onLoad={onLoad}
          style={{
            position: "absolute", top: "50%", left: "50%", width: size.w, height: size.h,
            transform: "translate(-50%, -50%)", border: 0, pointerEvents: "none",
          }}
        />
      ) : null}
    </div>
  );
}
