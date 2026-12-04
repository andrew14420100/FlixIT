// @ts-nocheck
/**
 * "Trailer e video": un solo player con playlist.
 * - Nel player solo video con un flusso diretto (HLS/MP4) delle fonti ufficiali; il flusso si carica
 *   solo quando si preme play.
 * - Qualità automatica (hls.js sceglie in base a rete e dimensioni) o scelta a mano; sottotitoli se il
 *   flusso li fornisce; play, avanzamento, volume e schermo intero dai controlli del browser, che
 *   funzionano anche con tastiera, lettori di schermo e telecomando.
 * - Un errore del video resta dentro il player: si può riprovare o passare al successivo.
 * - I video che esistono solo su YouTube o Vimeo non si incorporano: si apre la fonte ufficiale.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import { hiResTmdb } from "./imageQuality";
import useVideoPlaylist from "./useVideoPlaylist";

const isHls = (url) => /\.m3u8(?:$|[?#])/i.test(url || "") || /\/hls\//i.test(url || "");

export function qualityLabel(width, height) {
  const w = Number(width || 0);
  const h = Number(height || 0);
  if (w >= 3800 || h >= 2100) return "4K";
  if (w >= 2500 || h >= 1400) return "1440p";
  if (w >= 1900 || h >= 1000) return "1080p";
  if (w >= 1260 || h >= 700) return "720p";
  if (w >= 840 || h >= 460) return "480p";
  return h ? h + "p" : "SD";
}

const LANG = { it: "Italiano", en: "Inglese", es: "Spagnolo", fr: "Francese", de: "Tedesco", ja: "Giapponese", ko: "Coreano", pt: "Portoghese" };
const langName = (code) => LANG[String(code || "").slice(0, 2).toLowerCase()] || (code ? String(code).toUpperCase() : "Sottotitoli");

/** Player del singolo video. Monta il flusso alla creazione: il componente nasce solo dopo il play. */
function StreamPlayer({ item, onEnded, onNext, hasNext }) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const recovered = useRef(0);
  const [levels, setLevels] = useState([]);
  const [level, setLevel] = useState(-1); // -1 = automatica
  const [playingLevel, setPlayingLevel] = useState(null);
  const [subs, setSubs] = useState([]);
  const [sub, setSub] = useState(-1);
  const [waiting, setWaiting] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !item?.url) return undefined;
    setError(""); setWaiting(true); setLevels([]); setLevel(-1); setPlayingLevel(null); setSubs([]); setSub(-1);
    recovered.current = 0;
    let hls = null;
    const fail = (message) => { setWaiting(false); setError(message); };

    if (isHls(item.url) && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, capLevelToPlayerSize: true, startLevel: -1, subtitleDisplay: false });
      hlsRef.current = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        // Solo le qualità che questo browser sa decodificare: un livello in un codec non supportato
        // (per esempio HEVC su Chrome per Linux) comparirebbe nel menu senza poter partire.
        const canPlay = (l) => {
          const codec = l.videoCodec || (l.attrs && l.attrs.CODECS) || "";
          try { return !codec || !window.MediaSource || window.MediaSource.isTypeSupported(`video/mp4; codecs="${codec}"`); } catch { return true; }
        };
        const rows = (data.levels || hls.levels || []).map((l, index) => ({ index, width: l.width, height: l.height, bitrate: l.bitrate, codec: l.videoCodec || "", ok: canPlay(l) }));
        video.dataset.levels = (data.levels || hls.levels || []).map((l, i) => `${i}=${l.width}x${l.height}:${l.videoCodec || ""}:${l.bitrate}:${(l.attrs && (l.attrs["HDCP-LEVEL"] || "")) || ""}:${(l.attrs && l.attrs["VIDEO-RANGE"]) || ""}:${canPlay(l) ? "ok" : "no"}`).join(" ");
        setLevels(rows.filter((r) => r.ok));
      });
      // hls.js toglie i livelli che non riesce a caricare (per esempio una variante 1080p che risponde con
      // un errore): il menu segue l'elenco reale, così non offre una qualità che non può dare.
      hls.on(Hls.Events.LEVELS_UPDATED, (_e, data) => {
        const list = data.levels || hls.levels || [];
        video.dataset.hlsLevels = list.map((l) => `${l.width}x${l.height}`).join(" ");
        setLevels(list.map((l, index) => ({ index, width: l.width, height: l.height, bitrate: l.bitrate, codec: l.videoCodec || "", ok: true })));
        setLevel(-1);
        video.play().catch(() => setWaiting(false));
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
        const l = hls.levels?.[data.level];
        if (l) setPlayingLevel({ width: l.width, height: l.height });
        video.dataset.level = String(data.level);
      });
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_e, data) => {
        setSubs((data.subtitleTracks || []).map((t, index) => ({ index, lang: t.lang, name: t.name })));
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        video.dataset.lastError = String(data.details || data.type || "") + (data.response?.code ? ":" + data.response.code : "") + (data.level != null ? "@" + data.level : "");
        video.dataset.errors = (video.dataset.errors || "") + " " + video.dataset.lastError;
        if (!data.fatal) return;
        // Manifest irraggiungibile o illeggibile: riprovare in automatico lascerebbe solo una rotellina.
        if (/^manifest/i.test(String(data.details || ""))) {
          fail("Il video non si raggiunge in questo momento.");
          return;
        }
        if (recovered.current < 2 && data.type === Hls.ErrorTypes.NETWORK_ERROR) { recovered.current += 1; hls.startLoad(); return; }
        if (recovered.current < 2 && data.type === Hls.ErrorTypes.MEDIA_ERROR) { recovered.current += 1; hls.recoverMediaError(); return; }
        fail(data.type === Hls.ErrorTypes.NETWORK_ERROR ? "Il video non si raggiunge in questo momento." : "Il video non si può riprodurre su questo dispositivo.");
      });
      hls.loadSource(item.url);
      hls.attachMedia(video);
    } else {
      // Safari e TV con HLS nativo, o file MP4: qualità automatica del sistema.
      video.src = item.url;
      video.play().catch(() => setWaiting(false));
    }

    // Se dopo 25 secondi non è partito nulla, si dice e si offrono le alternative invece di attendere per sempre.
    let started = false;
    const watchdog = window.setTimeout(() => { if (!started) fail("Il video non parte: la fonte non risponde."); }, 25_000);
    const onWaiting = () => setWaiting(true);
    const onPlaying = () => { started = true; window.clearTimeout(watchdog); setWaiting(false); if (!hls) setPlayingLevel({ width: video.videoWidth, height: video.videoHeight }); };
    const onError = () => { if (!hls) fail("Il video non si può riprodurre su questo dispositivo."); };
    const onTracks = () => {
      if (hls) return;
      setSubs(Array.from(video.textTracks || []).filter((t) => t.kind === "subtitles" || t.kind === "captions").map((t, index) => ({ index, lang: t.language, name: t.label })));
    };
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("error", onError);
    video.textTracks?.addEventListener?.("addtrack", onTracks);
    return () => {
      window.clearTimeout(watchdog);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("error", onError);
      video.textTracks?.removeEventListener?.("addtrack", onTracks);
      hls?.destroy();
      hlsRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [item?.url, attempt]);

  const chooseLevel = (value) => {
    const n = Number(value);
    setLevel(n);
    const hls = hlsRef.current;
    if (!hls) return;
    // In automatico la qualità è limitata alle dimensioni del riquadro; una scelta a mano deve valere
    // davvero (altrimenti «1080p» resterebbe 720p in un riquadro piccolo).
    try {
      hls.capLevelToPlayerSize = n === -1;
      if (n !== -1) hls.autoLevelCapping = -1;
    } catch { /* versioni senza il setter */ }
    hls.currentLevel = n; // -1 torna all'automatica
    if (videoRef.current) videoRef.current.dataset.requested = `${n}->${hls.currentLevel}/${hls.nextLoadLevel}/${hls.autoLevelCapping}/${hls.maxAutoLevel}`;
  };

  const chooseSub = (value) => {
    const n = Number(value);
    setSub(n);
    const hls = hlsRef.current;
    if (hls) {
      hls.subtitleTrack = n;
      hls.subtitleDisplay = n >= 0;
    } else {
      Array.from(videoRef.current?.textTracks || []).filter((t) => t.kind === "subtitles" || t.kind === "captions")
        .forEach((t, index) => { t.mode = index === n ? "showing" : "disabled"; });
    }
  };

  const sortedLevels = [...levels].sort((a, b) => (b.width || 0) - (a.width || 0) || (b.bitrate || 0) - (a.bitrate || 0));
  const seenLabels = new Set();
  const qualityOptions = sortedLevels.filter((l) => { const k = qualityLabel(l.width, l.height); if (seenLabels.has(k)) return false; seenLabels.add(k); return true; });

  return (
    <div className="dc-stream">
      <video
        ref={videoRef}
        controls
        playsInline
        preload="none"
        onEnded={onEnded}
        aria-label={item.title + (item.languageLabel ? ", " + item.languageLabel : "")}
        data-testid="dc-video"
      />
      {waiting && !error ? <span className="dc-stream__spinner" role="status" aria-label="Caricamento del video" /> : null}
      {error ? (
        <div className="dc-stream__error" role="alert" data-testid="dc-video-error">
          <strong>{error}</strong>
          <span>La scheda resta utilizzabile: puoi riprovare o passare al video successivo.</span>
          <div className="dc-stream__actions">
            <button type="button" onClick={() => setAttempt((a) => a + 1)} data-testid="dc-retry">Riprova</button>
            {hasNext ? <button type="button" onClick={onNext} data-testid="dc-next">Video successivo</button> : null}
          </div>
        </div>
      ) : null}
      <div className="dc-stream__bar">
        <label className="dc-select">
          <span>Qualità</span>
          {qualityOptions.length > 1 ? (
            <select value={level} onChange={(e) => chooseLevel(e.target.value)} data-testid="dc-quality">
              <option value={-1}>Automatica{level === -1 && playingLevel ? " · " + qualityLabel(playingLevel.width, playingLevel.height) : ""}</option>
              {qualityOptions.map((l) => <option key={l.index} value={l.index}>{qualityLabel(l.width, l.height)}</option>)}
            </select>
          ) : (
            <em data-testid="dc-quality-auto">Automatica{playingLevel?.height ? " · " + qualityLabel(playingLevel.width, playingLevel.height) : ""}</em>
          )}
        </label>
        {subs.length ? (
          <label className="dc-select">
            <span>Sottotitoli</span>
            <select value={sub} onChange={(e) => chooseSub(e.target.value)} data-testid="dc-subtitles">
              <option value={-1}>Nessuno</option>
              {subs.map((s) => <option key={s.index} value={s.index}>{s.name || langName(s.lang)}</option>)}
            </select>
          </label>
        ) : null}
        <span className="dc-stream__source">{item.sourceLabel}</span>
      </div>
    </div>
  );
}

function legacyItems(directItems) {
  return (directItems || []).map((item, index) => ({
    id: "direct:" + item.url, url: item.url, title: index === 0 ? "Trailer ufficiale" : item.label || "Trailer",
    kind: "Trailer", language: "it", languageLabel: "Italiano", sourceLabel: "Fonte ufficiale",
  }));
}

function legacyLinks(videos) {
  return (videos || []).filter((v) => v.kind === "youtube" && v.key).map((v) => ({
    id: "youtube:" + v.key, url: "https://www.youtube.com/watch?v=" + v.key, title: v.title, kind: v.kindLabel,
    languageLabel: v.lang, language: v.lang === "Italiano" ? "it" : "", site: "YouTube", thumb: v.thumb,
  }));
}

export default function CinematicVideos({ mediaType, mediaId, directItems, videos, backdropUrl, onActiveChange }) {
  const playlist = useVideoPlaylist(mediaType, mediaId);
  const items = useMemo(() => {
    const rows = playlist.failed || (!playlist.items.length && playlist.loading) ? legacyItems(directItems) : playlist.items;
    const thumb = hiResTmdb(backdropUrl) || null;
    return rows.map((r) => ({ ...r, thumb }));
  }, [playlist.failed, playlist.loading, playlist.items, directItems, backdropUrl]);
  const links = playlist.failed ? legacyLinks(videos) : playlist.links;

  const [currentId, setCurrentId] = useState(null);
  const [playing, setPlaying] = useState(false);
  const current = items.find((item) => item.id === currentId) || items[0] || null;
  const currentIndex = current ? items.indexOf(current) : 0;
  const hasNext = currentIndex < items.length - 1;

  const firstId = items.length ? items[0].id : "";
  useEffect(() => { setCurrentId(null); setPlaying(false); }, [mediaId]);
  useEffect(() => { if (!items.some((i) => i.id === currentId)) setCurrentId(null); }, [firstId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onActiveChange?.(playing); }, [playing, onActiveChange]);

  const pick = useCallback((item) => { setCurrentId(item.id); setPlaying(true); }, []);
  const next = useCallback(() => { if (hasNext) pick(items[currentIndex + 1]); else setPlaying(false); }, [hasNext, items, currentIndex, pick]);

  if (!current && !links.length) return null;
  const italian = (item) => item.language === "it";
  const count = items.length + links.length;

  return (
    <section className="dc-section dc-reveal" aria-labelledby="dc-videos-title" data-testid="detail-videos">
      <div className="dc-section__head">
        <h2 id="dc-videos-title" className="dc-h2">Trailer e video</h2>
        <span className="dc-section__count">{count === 1 ? "1 video" : count + " video"}</span>
      </div>

      {current ? (
        <div className={"dc-videos" + (items.length > 1 ? " has-queue" : "")}>
          <div className="dc-player" data-testid="detail-video-player">
            {playing ? (
              <StreamPlayer key={current.id} item={current} onEnded={next} onNext={next} hasNext={hasNext} />
            ) : (
              <button type="button" className="dc-player__cover" aria-label={"Riproduci " + current.title} onClick={() => setPlaying(true)} data-testid="dc-play">
                {current.thumb ? <img key={current.thumb} src={current.thumb} alt="" loading="lazy" decoding="async" /> : null}
                <span className="dc-player__shade" aria-hidden="true" />
                <span className="dc-player__play" aria-hidden="true"><PlayArrowRoundedIcon sx={{ fontSize: 46 }} /></span>
                <span className="dc-player__caption">
                  <strong>{current.title}</strong>
                  <span className="dc-player__meta">
                    <span className="dc-tag">{current.kind}</span>
                    <span className={"dc-tag dc-tag--lang" + (italian(current) ? " is-it" : "")}>{current.languageLabel}</span>
                    {current.width ? <span className="dc-tag">{qualityLabel(current.width, current.height)}{current.hdr ? " HDR" : ""}</span> : null}
                  </span>
                </span>
              </button>
            )}
          </div>

          {items.length > 1 ? (
            <aside className="dc-queue" aria-label="Playlist dei video">
              <div className="dc-queue__inner">
                <div className="dc-queue__head">
                  <span className="dc-queue__label">Playlist</span>
                  <span className="dc-queue__count">{currentIndex + 1} / {items.length}</span>
                </div>
                <ol className="dc-queue__list">
                  {items.map((item, index) => {
                    const active = item.id === current.id;
                    const live = active && playing;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={"dc-qitem" + (active ? " is-active" : "") + (live ? " is-live" : "")}
                          aria-current={active ? "true" : undefined}
                          aria-label={(live ? "In riproduzione: " : "Riproduci ") + item.title + ", " + item.kind + ", " + item.languageLabel}
                          onClick={() => pick(item)}
                          data-testid="dc-qitem"
                        >
                          <span className="dc-qitem__index" aria-hidden="true">{live ? <span className="dc-eq"><i /><i /><i /></span> : index + 1}</span>
                          <span className="dc-qitem__thumb">
                            {item.thumb ? <img src={item.thumb} alt="" loading="lazy" decoding="async" /> : null}
                            <span className="dc-qitem__hover" aria-hidden="true"><PlayArrowRoundedIcon sx={{ fontSize: 30 }} /></span>
                          </span>
                          <span className="dc-qitem__text">
                            <span className="dc-qitem__title">{item.title}</span>
                            <span className="dc-qitem__meta">
                              <span className="dc-tag">{item.kind}</span>
                              <span className={"dc-tag dc-tag--lang" + (italian(item) ? " is-it" : "")}>{item.languageLabel}</span>
                              {item.width ? <span className="dc-tag">{qualityLabel(item.width, item.height)}</span> : null}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </aside>
          ) : null}
        </div>
      ) : null}

      {links.length ? (
        <div className="dc-links" data-testid="dc-links">
          <h3 className="dc-links__title">{current ? "Altri video ufficiali" : "Video ufficiali"}</h3>
          <p className="dc-links__note">Pubblicati solo su {Array.from(new Set(links.map((l) => l.site))).join(" e ")}: si aprono sulla fonte ufficiale.</p>
          <ul className="dc-links__list">
            {links.map((link) => (
              <li key={link.id}>
                <a href={link.url} target="_blank" rel="noopener noreferrer" className="dc-link" data-testid="dc-link">
                  <span className="dc-link__icon" aria-hidden="true"><PlayArrowRoundedIcon sx={{ fontSize: 22 }} /></span>
                  <span className="dc-link__text">
                    <span className="dc-link__title">{link.title}</span>
                    <span className="dc-link__meta">{link.kind} · {link.languageLabel} · {link.site} <OpenInNewRoundedIcon sx={{ fontSize: 14 }} aria-label="si apre in una nuova scheda" /></span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
