// @ts-nocheck
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Slider, { Settings } from "react-slick";
import { styled, Theme, useTheme } from "@mui/material/styles";
import useMediaQuery from "@mui/material/useMediaQuery";
import Box from "@mui/material/Box";
import CustomNavigation from "./slick-slider/CustomNavigation";
import VideoItemWithHover from "src/components/VideoItemWithHover";
import NetflixNavigationLink from "src/components/NetflixNavigationLink";
import { ARROW_MAX_WIDTH } from "src/constant";
import { MEDIA_TYPE } from "src/types/Common";
import useArtworkBatch from "src/hooks/useArtworkBatch";
import { genreNamesFromIds, italianGenreNames } from "src/utils/genres";
import "./homepage-slider-sparse.css";

const TARGET_ROW_ITEMS = 50;

const RootStyle = styled("div")(() => ({
  position: "relative",
  overflow: "visible",
}));

const StyledSlider = styled(Slider)(({ theme }: { theme: Theme }) => ({
  display: "flex !important",
  justifyContent: "flex-start",
  overflow: "visible !important",
  transform: "translate3d(0,0,0)",
  "& > .slick-list": {
    width: "100%",
    overflow: "visible !important",
    transform: "translate3d(0,0,0)",
    backfaceVisibility: "hidden",
    WebkitBackfaceVisibility: "hidden",
  },
  "& .slick-track": {
    marginLeft: "0 !important",
    marginRight: "0 !important",
    willChange: "transform",
    backfaceVisibility: "hidden",
    WebkitBackfaceVisibility: "hidden",
  },
  "& .slick-slide": {
    position: "relative",
    zIndex: 1,
    backfaceVisibility: "hidden",
    WebkitBackfaceVisibility: "hidden",
  },
  "& .slick-slide:hover": { zIndex: "2 !important" },
  "& .slick-slide > div": { height: "100%" },
  [theme.breakpoints.down("md")]: {
    "& .slick-list": { touchAction: "pan-y pinch-zoom" },
  },
}));

interface HomepageSliderProps {
  title: string;
  items: any[];
  linkTo?: string;
  compactSpacing?: boolean;
  rowId?: string;
  /** Sotto questa soglia la sezione non si mostra (niente file da 1 card). */
  minItems?: number;
}

const SKELETON_EXPIRY_MS = 10000;

const MOBILE_FIRST_ITEMS = 8;

function itemKey(item: any) {
  const id = item?.tmdbId || item?.tmdb_id || item?.id;
  if (!id) return "";
  const type = item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie";
  return `${type}-${id}`;
}

function uniqueItems(items: any[]) {
  const seen = new Set<string>();
  return (items || []).filter((item) => {
    const key = itemKey(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default function HomepageSlider({
  title,
  items,
  linkTo,
  compactSpacing = false,
  rowId,
  minItems = 1,
}: HomepageSliderProps) {
  const sliderRef = useRef<Slider>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const theme = useTheme();
  const isMobile = useMediaQuery("(max-width:899px)");
  const up1400 = useMediaQuery("(min-width:1400px)");
  const up1100 = useMediaQuery("(min-width:1100px)");
  const up900 = useMediaQuery("(min-width:900px)");
  const up600 = useMediaQuery("(min-width:600px)");

  const tiles = up1400 ? 7 : up1100 ? 6 : up900 ? 5 : up600 ? 3 : 2;
  const visibleTiles = isMobile
    ? 2.6
    : up1400 ? 7.3 : up1100 ? 6.3 : up900 ? 5.25 : 3;
  const scrollTiles = isMobile ? 1 : tiles;

  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [isSliding, setIsSliding] = useState(false);
  const [showExplore, setShowExplore] = useState(false);

  const visibleItems = useMemo(() => uniqueItems(items).slice(0, TARGET_ROW_ITEMS), [items]);
  const artworkBatch = useArtworkBatch(visibleItems, visibleItems.length > 0);
  const readyItems = useMemo(
    () => visibleItems.filter((item) => artworkBatch.isReady(item, "poster")),
    [visibleItems, artworkBatch.data, isMobile]
  );

  // Scadenza skeleton: oltre 10 s senza card si passa allo stato errore/riprova
  // (o si nasconde la sezione se troppo piccola), mai skeleton eterno.
  const [skeletonExpired, setSkeletonExpired] = useState(false);
  const firstItemKey = visibleItems[0] ? itemKey(visibleItems[0]) : "";
  useEffect(() => { setSkeletonExpired(false); }, [rowId, title, firstItemKey]);
  const waitingRaw = readyItems.length < minItems && artworkBatch.isFetching;
  useEffect(() => {
    if (!waitingRaw || skeletonExpired) return undefined;
    const timer = window.setTimeout(() => setSkeletonExpired(true), SKELETON_EXPIRY_MS);
    return () => window.clearTimeout(timer);
  }, [waitingRaw, skeletonExpired]);

  const initialRenderCount = useMemo(
    () => Math.min(TARGET_ROW_ITEMS, Math.max(isMobile ? 12 : 18, Math.ceil(visibleTiles * 3))),
    [isMobile, visibleTiles]
  );
  const [renderLimit, setRenderLimit] = useState(initialRenderCount);
  // Telefono: poche locandine per fila all'inizio, le altre arrivano scorrendo.
  const [mobileLimit, setMobileLimit] = useState(MOBILE_FIRST_ITEMS);
  // Telefono: la fila si riempie solo quando sta per entrare nello schermo.
  const [mobileNear, setMobileNear] = useState(false);
  useEffect(() => {
    if (!isMobile || mobileNear) return undefined;
    const node = rowRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setMobileNear(true);
      return undefined;
    }
    let done = false;
    const reveal = () => {
      if (done) return;
      done = true;
      setMobileNear(true);
    };
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) reveal();
    }, { rootMargin: "500px 0px" });
    observer.observe(node);
    // Rete di sicurezza: se IntersectionObserver non scatta (iOS, antenati con
    // overflow/transform, riordini CSS) la fila non deve restare skeleton.
    // Controllo geometrico a scroll/resize + scadenza dura a 6 s.
    let frame = 0;
    const checkRect = () => {
      frame = 0;
      const rect = node.getBoundingClientRect();
      if (rect.top < window.innerHeight + 600 && rect.bottom > -600) reveal();
    };
    const onScrollOrResize = () => {
      if (!frame) frame = window.requestAnimationFrame(checkRect);
    };
    checkRect();
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    const fallbackTimer = window.setTimeout(reveal, 6000);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
      if (frame) window.cancelAnimationFrame(frame);
      window.clearTimeout(fallbackTimer);
    };
  }, [isMobile, mobileNear, visibleItems.length]);

  useEffect(() => {
    setRenderLimit(initialRenderCount);
    setActiveSlideIndex(0);
  }, [rowId, title, initialRenderCount, visibleItems[0]?.id, visibleItems[0]?.tmdbId]);

  useEffect(() => {
    if (readyItems.length && renderLimit < Math.min(initialRenderCount, readyItems.length)) {
      setRenderLimit(Math.min(initialRenderCount, readyItems.length));
    }
  }, [readyItems.length, initialRenderCount, renderLimit]);

  // Artwork can resolve asynchronously and can also disappear after a failed
  // image candidate. Never leave react-slick pointing past the new row end.
  useEffect(() => {
    const lastStart = Math.max(0, readyItems.length - Math.ceil(visibleTiles));
    if (activeSlideIndex <= lastStart) return;
    setActiveSlideIndex(lastStart);
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => sliderRef.current?.slickGoTo(lastStart, true));
    }
  }, [readyItems.length, visibleTiles, activeSlideIndex]);

  const renderedItems = useMemo(
    () => readyItems.slice(0, Math.min(renderLimit, readyItems.length)),
    [readyItems, renderLimit]
  );

  const growRailIfNeeded = useCallback((index: number) => {
    if (renderLimit >= readyItems.length) return false;
    const buffer = Math.max(4, Math.ceil(visibleTiles * 2));
    if (index < renderLimit - buffer) return false;
    const chunk = Math.max(8, Math.ceil(visibleTiles * 3));
    setRenderLimit((current) => Math.min(readyItems.length, current + chunk));
    return true;
  }, [renderLimit, readyItems.length, visibleTiles]);

  const syncRowAxis = useCallback(() => {
    const row = rowRef.current;
    if (!row || typeof window === "undefined") return;

    const firstCard = (
      row.querySelector(".slick-slide.slick-active .netflix-standard-card-root") ||
      row.querySelector(".netflix-standard-card-root")
    ) as HTMLElement | null;
    if (!firstCard) return;

    const rowRect = row.getBoundingClientRect();
    const cardRect = firstCard.getBoundingClientRect();
    const axis = Math.max(0, Math.round((cardRect.left - rowRect.left) * 100) / 100);
    row.style.setProperty("--flix-row-axis", `${axis}px`);
  }, []);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || !renderedItems.length || typeof window === "undefined") return;

    let frame = window.requestAnimationFrame(syncRowAxis);
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(syncRowAxis);
    };

    window.addEventListener("resize", schedule, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    observer?.observe(row);

    const firstCard = (
      row.querySelector(".slick-slide.slick-active .netflix-standard-card-root") ||
      row.querySelector(".netflix-standard-card-root")
    ) as HTMLElement | null;
    if (firstCard) observer?.observe(firstCard);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [syncRowAxis, renderedItems.length, activeSlideIndex, isMobile, visibleTiles]);

  const pageCount = Math.max(1, Math.ceil(readyItems.length / Math.max(1, scrollTiles)));
  const activePage = Math.min(pageCount - 1, Math.floor(activeSlideIndex / Math.max(1, scrollTiles)));
  const isEnd =
    readyItems.length <= visibleTiles ||
    activeSlideIndex >= Math.max(0, readyItems.length - Math.ceil(visibleTiles));

  const settings: Settings = {
    speed: 620,
    cssEase: "cubic-bezier(.21,0,.07,1)",
    arrows: false,
    dots: false,
    infinite: false,
    swipe: true,
    swipeToSlide: true,
    draggable: true,
    touchMove: true,
    waitForAnimate: true,
    useCSS: true,
    useTransform: !isMobile,
    adaptiveHeight: false,
    lazyLoad: isMobile ? undefined : "ondemand",
    slidesToShow: visibleTiles,
    slidesToScroll: scrollTiles,
    beforeChange: (_current, next) => {
      growRailIfNeeded(next);
      setIsSliding(true);
      setActiveSlideIndex(next);
    },
    afterChange: (current) => {
      growRailIfNeeded(current);
      setActiveSlideIndex(current);
      setIsSliding(false);
    },
  };

  const handleNext = useCallback(() => {
    const target = activeSlideIndex + scrollTiles;
    const grew = growRailIfNeeded(target);
    // setRenderLimit is asynchronous. When the user reaches the mounted tail,
    // slickNext used to run before the next cards existed and the arrow looked
    // broken. Give React one frame to mount the additional chunk first.
    if (grew && typeof window !== "undefined") {
      window.requestAnimationFrame(() => sliderRef.current?.slickNext());
      return;
    }
    sliderRef.current?.slickNext();
  }, [growRailIfNeeded, activeSlideIndex, scrollTiles]);
  const handlePrevious = useCallback(() => sliderRef.current?.slickPrev(), []);

  if (visibleItems.length < minItems) return null;

  // Sezione vuota/quasi vuota = sezione inesistente. Finché l'artwork sta
  // arrivando si mostra lo skeleton (con scadenza); a caricamento finito o
  // scaduto, sotto soglia la sezione sparisce, senza card si mostra un
  // errore compatto con «Riprova» invece dello skeleton eterno.
  const waitingForFirstCards = waitingRaw && !skeletonExpired;
  if (readyItems.length < minItems && !waitingForFirstCards) {
    if (readyItems.length === 0 && (artworkBatch.error || skeletonExpired)) {
      return (
        <section
          className="dgr"
          data-testid={`homepage-slider-error-${title.toLowerCase().replace(/\s+/g, "-")}`}
          aria-label={title}
          style={{ padding: "10px var(--dgm-gutter, 4%) 18px" }}
        >
          <h2 className="dgr__title" style={{ margin: "0 0 8px" }}>{title}</h2>
          <p style={{ margin: 0, color: "rgba(255,255,255,.65)", fontSize: 14 }}>
            Non riusciamo a caricare le copertine.{" "}
            <button
              type="button"
              onClick={() => { setSkeletonExpired(false); artworkBatch.refetch?.(); }}
              style={{
                background: "rgba(255,255,255,.1)", color: "#fff", border: "1px solid rgba(255,255,255,.25)",
                borderRadius: 999, padding: "6px 14px", fontWeight: 700, cursor: "pointer",
              }}
            >
              Riprova
            </button>
          </p>
        </section>
      );
    }
    return null;
  }

  // Pochi titoli: la sezione resta (anche con 1 card, regola Andrea) ma si
  // presenta bene — 1 titolo editoriale largo, 2-3 card grandi in fila rada.
  // Niente duplicati di riempimento.
  if (!waitingForFirstCards && readyItems.length >= 1 && readyItems.length <= 3 && visibleItems.length <= 3) {
    const testId = `homepage-slider-${title.toLowerCase().replace(/\s+/g, "-")}`;
    const mediaOf = (item) => (item?.type === "tv" || item?.media_type === "tv" ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie);
    if (readyItems.length === 1) {
      const item = readyItems[0];
      const type = item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie";
      const year = String(item?.year || item?.release_date || item?.first_air_date || "").slice(0, 4);
      const genres = (italianGenreNames(item?.genres || item?.genre_names, type).length
        ? italianGenreNames(item?.genres || item?.genre_names, type)
        : genreNamesFromIds(item?.genre_ids, type)).slice(0, 3);
      const meta = [/^\d{4}$/.test(year) ? year : "", type === "tv" ? "Serie TV" : "Film", ...genres].filter(Boolean).join(" · ");
      return (
        <section ref={rowRef as any} id={rowId} className="dg-sparse" data-testid={testId} aria-label={title}>
          <div className="dg-sparse__head"><h2 className="dg-sparse__title">{title}</h2></div>
          <div className="dg-editorial" data-testid="sparse-editorial-card">
            <div className="dg-editorial__poster">
              <VideoItemWithHover video={item} mediaType={mediaOf(item)} watch={item?.watch} suppressHover={isMobile} caption={false} />
            </div>
            <div className="dg-editorial__body">
              <h3 className="dg-editorial__name">{item?.title || item?.name || ""}</h3>
              {meta ? <p className="dg-editorial__meta">{meta}</p> : null}
              {item?.overview ? <p className="dg-editorial__overview">{item.overview}</p> : null}
              <a className="dg-editorial__cta" href={`/browse/${type}/${item?.tmdbId || item?.tmdb_id || item?.id}`}>Scopri di più</a>
            </div>
          </div>
        </section>
      );
    }
    return (
      <section ref={rowRef as any} id={rowId} className="dg-sparse" data-testid={testId} aria-label={title}>
        <div className="dg-sparse__head"><h2 className="dg-sparse__title">{title}</h2></div>
        <div className="dg-sparse__track" role="list">
          {readyItems.map((item, index) => (
            <div className="dg-sparse__item" role="listitem" key={itemKey(item) || `item-${index}`}>
              <VideoItemWithHover video={item} mediaType={mediaOf(item)} watch={item?.watch} suppressHover={isMobile} />
            </div>
          ))}
        </div>
      </section>
    );
  }

  // Telefono: fila semplice a scorrimento nativo (niente carosello), titolo chiaro
  // e «Tutti» per aprire la sezione intera.
  if (isMobile) {
    const testId = `homepage-slider-${title.toLowerCase().replace(/\s+/g, "-")}`;
    const mobileItems = readyItems.slice(0, Math.min(mobileLimit, TARGET_ROW_ITEMS));
    const canGrow = mobileItems.length < Math.min(readyItems.length, TARGET_ROW_ITEMS);
    const onTrackScroll = canGrow
      ? (event) => {
          const el = event.currentTarget;
          if (el.scrollLeft + el.clientWidth > el.scrollWidth - el.clientWidth * 0.6) {
            setMobileLimit((value) => value + MOBILE_FIRST_ITEMS);
          }
        }
      : undefined;
    return (
      <section ref={rowRef as any} id={rowId} className="dgr" data-testid={testId}>
        <div className="dgr__head">
          <h2 className="dgr__title">{title}</h2>
          {linkTo ? (
            <NetflixNavigationLink to={linkTo} className="dgr__all" aria-label={`Vedi tutti: ${title}`}>
              Tutti <span aria-hidden="true">›</span>
            </NetflixNavigationLink>
          ) : null}
        </div>
        <div className="dgr__track" role="list" onScroll={onTrackScroll}>
          {waitingForFirstCards || !mobileNear
            ? Array.from({ length: 4 }).map((_, index) => (
                <div className="dgr__item dgr__item--ghost" key={index} aria-hidden="true" />
              ))
            : mobileItems.map((item, index) => {
                const mediaType = item?.type === "tv" || item?.media_type === "tv"
                  ? MEDIA_TYPE.Tv
                  : MEDIA_TYPE.Movie;
                return (
                  <div className="dgr__item" role="listitem" key={itemKey(item) || `item-${index}`}>
                    <VideoItemWithHover video={item} mediaType={mediaType} watch={item?.watch} suppressHover />
                  </div>
                );
              })}
        </div>
      </section>
    );
  }

  const headerContent = (
    <Box className="header-wrap" sx={{ display: "inline-flex", alignItems: "baseline", whiteSpace: "nowrap" }}>
      <Box className="label">{title}</Box>
      {linkTo ? (
        <Box
          className="browse"
          sx={{
            ml: "8px",
            overflow: "hidden",
            opacity: showExplore ? 1 : 0,
            maxWidth: showExplore ? "150px" : "0px",
            transform: showExplore ? "translateX(0)" : "translateX(-6px)",
            transition: "opacity .2s ease, max-width .25s ease, transform .25s ease",
            color: "#54b9c5",
            fontSize: "13px",
            fontWeight: 700,
          }}
        >
          Sfoglia tutti ›
        </Box>
      ) : null}
    </Box>
  );

  return (
    <Box
      ref={rowRef}
      id={rowId}
      className={`slider-row${compactSpacing ? " compact-row" : ""}`}
      data-testid={`homepage-slider-${title.toLowerCase().replace(/\s+/g, "-")}`}
      data-sliding={isSliding ? "true" : "false"}
      sx={{
        position: "relative",
        width: "100%",
        boxSizing: "border-box",
        userSelect: "none",
        overflow: "visible",
        zIndex: 1,
        fontFamily: 'Inter,\"Helvetica Neue\",Helvetica,Arial,sans-serif',
        color: "#e8e8e8",
      }}
    >
      <Box
        className="row-header"
        sx={{
          position: "relative",
          zIndex: 2,
          display: "flex",
          alignItems: "center",
        }}
      >
        {linkTo ? (
          <NetflixNavigationLink
            to={linkTo}
            sx={{
              color: "#fff",
              textDecoration: "none",
              display: "inline-flex",
              alignItems: "center",
            }}
            onMouseEnter={() => setShowExplore(true)}
            onMouseLeave={() => setShowExplore(false)}
          >
            {headerContent}
          </NetflixNavigationLink>
        ) : (
          <Box sx={{ color: "#fff", display: "inline-flex", alignItems: "center" }}>
            {headerContent}
          </Box>
        )}

        {pageCount > 1 ? (
          <Box
            className="tab-indicator"
            sx={{
              ml: "auto",
              display: { xs: "none", md: "flex" },
              gap: "2px",
              alignItems: "center",
              opacity: .9,
            }}
          >
            {Array.from({ length: pageCount }).map((_, index) => (
              <Box
                key={index}
                sx={{
                  width: "12px",
                  height: "2px",
                  bgcolor: index === activePage ? "rgba(255,255,255,.95)" : "rgba(255,255,255,.28)",
                }}
              />
            ))}
          </Box>
        ) : null}
      </Box>

      <Box className="slider" sx={{ position: "relative", zIndex: 3, width: "100%", overflow: "visible" }}>
        <Box className="show-peek" sx={{ width: "100%", pr: 0, boxSizing: "border-box", overflow: "visible" }}>
          {waitingForFirstCards ? (
            <Box sx={{ display: "flex", gap: { xs: "4px", md: "7px" }, overflow: "hidden", width: "100%" }}>
              {Array.from({ length: Math.ceil(visibleTiles) + 1 }).map((_, index) => (
                <Box
                  key={index}
                  sx={{
                    flex: `0 0 ${100 / visibleTiles}%`,
                    maxWidth: `calc(${100 / visibleTiles}% - 4px)`,
                    aspectRatio: "2 / 3",
                    borderRadius: { xs: "5px", md: "4px" },
                    bgcolor: "#222",
                    opacity: .72,
                    animation: "flixPulse 1.15s ease-in-out infinite",
                  }}
                />
              ))}
            </Box>
          ) : (
            <RootStyle className="slider-content">
              <CustomNavigation
                isEnd={isEnd}
                arrowWidth={ARROW_MAX_WIDTH}
                onNext={handleNext}
                onPrevious={handlePrevious}
                activeSlideIndex={activeSlideIndex}
              >
                <StyledSlider ref={sliderRef} {...settings} theme={theme}>
                  {renderedItems.map((item, index) => {
                    const mediaType = item?.type === "tv" || item?.media_type === "tv"
                      ? MEDIA_TYPE.Tv
                      : MEDIA_TYPE.Movie;
                    return (
                      <Box
                        className="slider-item"
                        key={itemKey(item) || `item-${index}`}
                        sx={{
                          px: { xs: "2px", md: "3.5px" },
                          boxSizing: "border-box",
                          position: "relative",
                        }}
                      >
                        <VideoItemWithHover
                          video={item}
                          mediaType={mediaType}
                          watch={item?.watch}
                          suppressHover={isSliding}
                        />
                      </Box>
                    );
                  })}
                </StyledSlider>
              </CustomNavigation>
            </RootStyle>
          )}
        </Box>
      </Box>
    </Box>
  );
}
