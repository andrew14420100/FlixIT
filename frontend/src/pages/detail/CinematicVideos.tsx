// @ts-nocheck
/** Sezione "Trailer e video": player grande + playlist. Trailer diretti nativi, video TMDB via YouTube. */
import { useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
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
  const currentIndex = current ? items.indexOf(current) : 0;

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
  const italian = (item) => item.lang === "Italiano";

  return (
    <section className="dc-section dc-reveal" aria-labelledby="dc-videos-title" data-testid="detail-videos">
      <div className="dc-section__head">
        <h2 id="dc-videos-title" className="dc-h2">Trailer e video</h2>
        <span className="dc-section__count">{items.length === 1 ? "1 video" : items.length + " video"}</span>
      </div>
      <div className={"dc-videos" + (items.length > 1 ? " has-queue" : "")}>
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
              <span className="dc-player__play" aria-hidden="true"><PlayArrowRoundedIcon sx={{ fontSize: 46 }} /></span>
              <span className="dc-player__caption">
                <strong>{current.title}</strong>
                <span className="dc-player__meta">
                  <span className="dc-tag">{current.kindLabel}</span>
                  <span className={"dc-tag dc-tag--lang" + (italian(current) ? " is-it" : "")}>{current.lang}</span>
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
                        aria-label={(live ? "In riproduzione: " : "Riproduci ") + item.title + ", " + item.kindLabel + ", " + item.lang}
                        onClick={() => pick(item)}
                      >
                        <span className="dc-qitem__index" aria-hidden="true">
                          {live ? <span className="dc-eq"><i /><i /><i /></span> : index + 1}
                        </span>
                        <span className="dc-qitem__thumb">
                          {item.thumb ? <img src={item.thumb} alt="" loading="lazy" decoding="async" {...fallbackHandlers(item.thumbFallback)} /> : null}
                          <span className="dc-qitem__hover" aria-hidden="true"><PlayArrowRoundedIcon sx={{ fontSize: 30 }} /></span>
                        </span>
                        <span className="dc-qitem__text">
                          <span className="dc-qitem__title">{item.title}</span>
                          <span className="dc-qitem__meta">
                            <span className="dc-tag">{item.kindLabel}</span>
                            <span className={"dc-tag dc-tag--lang" + (italian(item) ? " is-it" : "")}>{item.lang}</span>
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
    </section>
  );
}
