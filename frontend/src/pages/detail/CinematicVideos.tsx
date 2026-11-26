// @ts-nocheck
/** Sezione "Trailer e video": player grande + playlist. Trailer diretti nativi, video TMDB via YouTube. */
import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import { fallbackHandlers, hiResTmdb } from "./imageQuality";

function isHls(url) {
  return /\.m3u8(?:$|[?#])/i.test(url || "") || /\/hls\//i.test(url || "");
}

/** Video con controlli; i flussi HLS passano da hls.js dove il browser non li legge da solo. */
function DirectVideo({ url, onEnded }) {
  const ref = useRef(null);
  useEffect(() => {
    const video = ref.current;
    if (!video || !url) return undefined;
    let hls = null;
    if (isHls(url) && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, capLevelToPlayerSize: false });
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        // Qualita' massima disponibile fin dal primo fotogramma.
        const levels = hls.levels || [];
        let best = 0;
        levels.forEach((level, index) => {
          const top = levels[best];
          if ((level.height || 0) > (top.height || 0) || ((level.height || 0) === (top.height || 0) && (level.bitrate || 0) > (top.bitrate || 0))) best = index;
        });
        if (levels.length) { hls.startLevel = best; hls.currentLevel = best; }
        video.play().catch(() => undefined);
      });
    } else {
      video.src = url;
      video.play().catch(() => undefined);
    }
    return () => {
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [url]);
  return <video ref={ref} controls playsInline onEnded={onEnded} />;
}

const PlayIcon = ({ size = 32 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor" /></svg>
);

export default function CinematicVideos({ directItems, videos, backdropUrl, onActiveChange }) {
  const items = useMemo(() => {
    const direct = (directItems || []).map((item, index) => ({
      id: "direct:" + item.url,
      kind: "direct",
      url: item.url,
      title: index === 0 ? "Trailer ufficiale" : item.label || "Trailer",
      kindLabel: "Trailer",
      lang: "Italiano",
      thumb: hiResTmdb(backdropUrl) || null,
    }));
    return [...direct, ...(videos || [])];
  }, [directItems, videos, backdropUrl]);

  const [currentId, setCurrentId] = useState(null);
  const [playing, setPlaying] = useState(false);
  const current = items.find((item) => item.id === currentId) || items[0] || null;

  const firstId = items.length ? items[0].id : "";
  useEffect(() => {
    setCurrentId(null);
    setPlaying(false);
  }, [firstId]);

  useEffect(() => {
    onActiveChange?.(playing);
  }, [playing, onActiveChange]);

  if (!current) return null;

  const pick = (item) => {
    setCurrentId(item.id);
    setPlaying(true);
  };

  return (
    <section className="dc-section dc-reveal" aria-labelledby="dc-videos-title" data-testid="detail-videos">
      <div className="dc-section__head">
        <h2 id="dc-videos-title" className="dc-h2">Trailer e video</h2>
        <span className="dc-section__count">{items.length === 1 ? "1 video" : items.length + " video"}</span>
      </div>
      <div className="dc-videos">
        <div className="dc-player" data-testid="detail-video-player">
          {playing ? (
            current.kind === "youtube" ? (
              <iframe
                key={current.id}
                src={"https://www.youtube-nocookie.com/embed/" + current.key + "?autoplay=1&rel=0&modestbranding=1&playsinline=1&hl=it&cc_lang_pref=it"}
                title={current.title}
                allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            ) : (
              <DirectVideo key={current.id} url={current.url} onEnded={() => setPlaying(false)} />
            )
          ) : (
            <button type="button" className="dc-player__cover" aria-label={"Riproduci " + current.title} onClick={() => setPlaying(true)}>
              {current.thumb ? <img key={current.thumb} src={current.thumb} alt="" loading="lazy" decoding="async" {...fallbackHandlers(current.thumbFallback)} /> : null}
              <span className="dc-player__shade" aria-hidden="true" />
              <span className="dc-player__play" aria-hidden="true"><PlayIcon /></span>
              <span className="dc-player__caption">
                <strong>{current.title}</strong>
                <span>{current.kindLabel} · {current.lang}</span>
              </span>
            </button>
          )}
        </div>

        {items.length > 1 ? (
          <ol className="dc-playlist" aria-label="Altri video">
            {items.map((item) => {
              const active = item.id === current.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={"dc-playlist__item" + (active ? " is-active" : "")}
                    aria-current={active ? "true" : undefined}
                    onClick={() => pick(item)}
                  >
                    <span className="dc-playlist__thumb">
                      {item.thumb ? <img src={item.thumb} alt="" loading="lazy" decoding="async" {...fallbackHandlers(item.thumbFallback)} /> : null}
                      <span className="dc-playlist__kind">{item.kindLabel}</span>
                    </span>
                    <span className="dc-playlist__text">
                      <span className="dc-playlist__title">{item.title}</span>
                      <span className="dc-playlist__lang">
                        {active && playing ? <span className="dc-pulse" aria-hidden="true" /> : null}
                        {active && playing ? "In riproduzione · " : ""}{item.lang}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>
    </section>
  );
}
