// @ts-nocheck
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";

import HeroSection from "src/components/HeroSection";
import MainLoadingScreen from "src/components/MainLoadingScreen";
import TelegramBanner from "src/components/telegram/TelegramBanner";
import { MyPlatformsBar } from "src/components/myPlatforms/MyPlatforms";
import { useUserFeatures, requestProviders, providersOf, onProviders, keyOf as platformKey } from "src/store/userFeatures";
import HomepageSlider from "src/components/HomepageSlider";
import ContinueWatchingRow from "src/components/ContinueWatchingRow";
import Top10Row from "src/components/Top10Row";
import { useContinueWatching } from "src/hooks/useContinueWatching";
import { MEDIA_TYPE } from "src/types/Common";
import { heroWarmUrls } from "src/utils/heroImage";

const HOME_BOOTSTRAP_FAST_URL = "/api/public/home-bootstrap-fast";
const HOME_BOOTSTRAP_FULL_URL = "/api/public/home-bootstrap";
const HOME_QUERY_KEY = ["home-bootstrap-v12-solo-piattaforme"];
const HOME_CACHE_KEY = "flix-home-bootstrap-v12-solo-piattaforme";
const OLD_HOME_CACHE_KEYS = ["flix-home-bootstrap-v11-italian-home"];
// File «In arrivo»: titoli non ancora usciti, mai mostrati nel sito.
const HIDDEN_SECTION_TYPES = new Set(["upcoming"]);
const HOME_STALE_MS = 60 * 1000;
const HOME_GC_MS = 24 * 60 * 60 * 1000;

function readHomeCache() {
  if (typeof window === "undefined") return null;
  try {
    OLD_HOME_CACHE_KEYS.forEach((key) => window.localStorage.removeItem(key));
  } catch {}
  try {
    const parsed = JSON.parse(window.localStorage.getItem(HOME_CACHE_KEY) || "null");
    if (!parsed?.savedAt || !parsed?.data || !Array.isArray(parsed.data?.rows)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isPriorityRow(row) {
  if (row?.section_type === "top10") return true;
  const name = String(row?.name || "").toLowerCase();
  return name.includes("titoli del momento") || name.includes("hai guardato");
}

function writeHomeCache(data) {
  if (typeof window === "undefined" || !data?.rows?.length) return;
  // La copia della home pesa circa 800 kB: serializzarla blocca il processore per decine di millisecondi
  // (centinaia su un telefono lento). Si scrive quando il browser è libero, non durante il primo disegno.
  const idle = (window as any).requestIdleCallback;
  if (idle) idle(() => storeHomeCache(data), { timeout: 5000 });
  else window.setTimeout(() => storeHomeCache(data), 2000);
}

function storeHomeCache(data) {
  try {
    // Store exactly what the page renders. Never truncate rows/items in the
    // persistence layer: refresh must start from the complete accepted snapshot.
    window.localStorage.setItem(
      HOME_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {}
}

function warmImage(url: any, priority: "high" | "auto" = "auto") {
  const src = String(url || "").trim();
  if (!src || typeof Image === "undefined") return;
  const image = new Image();
  image.decoding = "async";
  image.fetchPriority = priority;
  image.src = src;
}

function isScSource(value: any) {
  const source = String(value || "").trim().toLowerCase();
  return !!source;
}

function warmCriticalHero(hero: any) {
  if (!hero) return;
  const { image, logo } = heroWarmUrls(hero);
  if (isScSource(hero?.assets?.logo_source)) warmImage(logo, "high");
  warmImage(image, "high");
}

function itemKey(item) {
  const id = Number(item?.tmdbId || item?.tmdb_id || item?.id || 0);
  if (!id) return "";
  const type = item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie";
  return `${type}:${id}`;
}

function normalizeRows(rows = [], filterMediaType, initialClaimed = new Set()) {
  const filteredPage = filterMediaType === "movie" || filterMediaType === "tv";
  const claimed = new Set(initialClaimed);
  return (rows || [])
    .map((row, rowIndex) => {
      const type = row?.section_type || "";
      const seen = new Set();
      const items = (row?.items || []).filter((item) => {
        if (!item) return false;
        const key = itemKey(item);
        if (!key || seen.has(key) || (!filteredPage && claimed.has(key))) return false;
        seen.add(key);

        if (filteredPage) {
          const itemType = item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie";
          if (itemType !== filterMediaType) return false;
        }
        return true;
      });

      const limit = type === "top10" ? 10 : 50;
      const visible = items.slice(0, limit);
      // Sezione senza titoli reali: sparisce senza reclamare nulla.
      // Con anche 1 solo titolo resta visibile: si riempie man mano che
      // Andrea aggiunge contenuti (richiesta esplicita, v2.40.0).
      if (visible.length < 1) {
        return { ...row, key: row?.key || `${type || "row"}-${rowIndex}`, items: [] };
      }
      if (!filteredPage) visible.forEach((item) => claimed.add(itemKey(item)));
      return {
        ...row,
        key: row?.key || `${type || "row"}-${rowIndex}`,
        items: visible,
      };
    })
    // Tutte le sezioni con almeno 1 titolo reale restano (v2.40.0).
    .filter((row) => row.items.length >= 1
      && (!filteredPage || row.section_type !== "top10"));
}

async function fetchBootstrapUrl(url: string, signal?: AbortSignal) {
  // Timeout duro (12 s): una richiesta appesa non deve bloccare home/hero.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const onOuterAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onOuterAbort, { once: true });
  }
  let response;
  try {
    response = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onOuterAbort);
  }
  if (!response.ok) throw new Error(`Home bootstrap ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data?.rows)) throw new Error("Home bootstrap non valido");
  // Backend appena riavviato: home vuota. È un errore da riprovare, non dati da mostrare: così resta
  // visibile l'ultima home valida (copia nel browser) invece di una pagina vuota.
  if (!data.rows.length) throw new Error("Home in preparazione");
  warmCriticalHero(data?.hero);
  return data;
}

let sharedFullPromise: Promise<any> | null = null;
function fetchFullHomeBootstrap(signal?: AbortSignal) {
  if (sharedFullPromise) return sharedFullPromise;
  let shared: Promise<any>;
  shared = fetchBootstrapUrl(HOME_BOOTSTRAP_FULL_URL, signal)
    .then((data) => ({ ...data, compact: false }))
    .finally(() => {
      if (typeof window !== "undefined") {
        window.setTimeout(() => {
          if (sharedFullPromise === shared) sharedFullPromise = null;
        }, 5000);
      } else if (sharedFullPromise === shared) {
        sharedFullPromise = null;
      }
    });
  sharedFullPromise = shared;
  return shared;
}

let sharedFastPromise: Promise<any> | null = null;
function fetchFastHomeBootstrap(signal?: AbortSignal) {
  if (sharedFastPromise) return sharedFastPromise;

  const headPromise = typeof window !== "undefined"
    ? (window as any).__FLIXIT_HOME_FAST_PROMISE__
    : null;

  const firstRequest = headPromise
    ? Promise.resolve(headPromise).then(async (data: any) => {
        try { (window as any).__FLIXIT_HOME_FAST_PROMISE__ = null; } catch {}
        if (data?.rows?.length) {
          warmCriticalHero(data?.hero);
          return data;
        }
        return fetchFullHomeBootstrap(signal);
      })
    : fetchBootstrapUrl(HOME_BOOTSTRAP_FAST_URL, signal);

  let shared: Promise<any>;
  shared = firstRequest
    .then(async (data) => {
      // Never publish a partial/compact Home and append sections later. If the
      // fast endpoint says its snapshot is incomplete, resolve the complete one
      // before React accepts the new value.
      if (data?.compact === true) return fetchFullHomeBootstrap(signal);
      return data;
    })
    .catch(async (error) => {
      if (signal?.aborted) throw error;
      return fetchFullHomeBootstrap(signal);
    })
    .finally(() => {
      if (typeof window !== "undefined") {
        window.setTimeout(() => {
          if (sharedFastPromise === shared) sharedFastPromise = null;
        }, 1500);
      } else if (sharedFastPromise === shared) {
        sharedFastPromise = null;
      }
    });
  sharedFastPromise = shared;
  return shared;
}

const MODULE_HOME_CACHE = typeof window !== "undefined" ? readHomeCache() : null;
if (MODULE_HOME_CACHE?.data?.hero) warmCriticalHero(MODULE_HOME_CACHE.data.hero);

const EARLY_HOME_BOOTSTRAP_PROMISE =
  typeof window !== "undefined" ? fetchFastHomeBootstrap().catch(() => null) : null;
let earlyHomeBootstrapConsumed = false;

export async function loader() {
  return null;
}

export function Component() {
  const { mediaType: filterMediaType } = useParams();
  const filteredPage = filterMediaType === "movie" || filterMediaType === "tv";
  const currentMediaType = filterMediaType === "tv" ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie;
  const { items: progressItems, username, removeItem } = useContinueWatching();

  const catalog = useHlsCatalog();
  const continueItems = useMemo(() => {
    if (filteredPage) return [];
    return (progressItems || []).filter(catalog.includes)
      .filter((item) => {
        const duration = Number(item?.duration || 0);
        const progress = Number(item?.progress || 0);
        if (duration > 0 && progress / duration >= 0.95) return false;
        return true;
      })
      .map((item) => ({
        tmdbId: item.tmdb_id,
        id: item.tmdb_id,
        type: item.media_type,
        media_type: item.media_type,
        title: item.title,
        name: item.title,
        backdrop_path: item.backdrop_path,
        poster_path: item.poster_path,
        year: item.year,
        release_date: item.release_date,
        first_air_date: item.first_air_date,
        genre_ids: item.genre_ids || [],
        watch: {
          progress: item.progress,
          duration: item.duration,
          percent: item.duration > 0
            ? Math.min(100, Math.max(0, (item.progress / item.duration) * 100))
            : 0,
          season: item.season,
          episode: item.episode,
          onRemove: () => removeItem(item.tmdb_id),
        },
      }));
  }, [progressItems, filteredPage, removeItem, catalog]);

  const continueKeys = useMemo(
    () => new Set(continueItems.map(itemKey).filter(Boolean)),
    [continueItems]
  );

  const initialCache = useMemo(() => MODULE_HOME_CACHE || readHomeCache(), []);
  const { data: bootstrap } = useQuery({
    queryKey: HOME_QUERY_KEY,
    queryFn: async ({ signal }: any) => {
      if (!earlyHomeBootstrapConsumed && EARLY_HOME_BOOTSTRAP_PROMISE) {
        earlyHomeBootstrapConsumed = true;
        const early = await EARLY_HOME_BOOTSTRAP_PROMISE;
        if (early?.rows?.length) return early;
      }
      return fetchFastHomeBootstrap(signal);
    },
    initialData: initialCache?.data,
    initialDataUpdatedAt: initialCache?.savedAt || 0,
    staleTime: HOME_STALE_MS,
    gcTime: HOME_GC_MS,
    // La copia salvata serve solo a mostrare subito la pagina: si aggiorna sempre.
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    // Durante un riavvio del backend si riprova con pause crescenti (1,5 s, 3 s, 6 s, 10 s...)
    // mostrando intanto l'ultima home valida.
    retry: 6,
    retryDelay: (attempt) => Math.min(1500 * 2 ** attempt, 10_000),
  });

  useEffect(() => {
    if (bootstrap?.rows?.length && bootstrap !== MODULE_HOME_CACHE?.data) writeHomeCache(bootstrap);
  }, [bootstrap]);

  const heroLogoUrl = isScSource(bootstrap?.hero?.assets?.logo_source)
    ? (bootstrap?.hero?.assets?.logo_path || bootstrap?.hero?.assets?.logo_url || null)
    : null;
  const heroWarm = useMemo(() => heroWarmUrls(bootstrap?.hero), [bootstrap?.hero]);

  useEffect(() => {
    // Stessi indirizzi di HeroSection (prima: il percorso TMDB nudo, che il browser chiedeva al sito).
    if (heroLogoUrl) warmImage(heroWarm.logo, "high");
    warmImage(heroWarm.image, "high");
  }, [heroLogoUrl, heroWarm]);


  const available = useMemo(() => catalog.items.filter(item => !filteredPage || item.type === filterMediaType),
    [catalog, filteredPage, filterMediaType]);
  const hero = useMemo(() => {
    const current = bootstrap?.hero;
    if (available.some(item => item.type === current?.mediaType && item.id === Number(current?.contentId))) return current;
    const first = available[0];
    return first ? { contentId: String(first.id), mediaType: first.type, customTitle: first.title } : null;
  }, [available, bootstrap?.hero]);
  // «Appena aggiunti»: il catalogo reale caricati (HLS/Bunny), dal più recente.
  // Le righe home-bootstrap sono liste TMDB (trending/now playing) filtrate sul
  // catalogo: un titolo appena caricato che non è in quelle liste non compariva
  // da nessuna parte in home. Qui invece la sorgente è l'archivio hls_only
  // ordinato per data di aggiunta, con locandine TMDB; se non risponde si usa
  // il catalogo HLS già caricato (stesso ordine, artwork risolto dalle card).
  const { data: latestArchive } = useQuery({
    queryKey: ["home-latest-catalog", filteredPage ? filterMediaType : "all"],
    queryFn: async ({ signal }: any) => {
      const type = filteredPage ? `&type=${filterMediaType}` : "";
      const response = await fetch(`/api/public/archive?hls_only=true&sort=added&page=1${type}`, {
        signal, cache: "no-store", headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`Archivio ${response.status}`);
      const data = await response.json();
      return Array.isArray(data?.items) ? data.items : [];
    },
    staleTime: 60 * 1000,
    refetchInterval: 60 * 1000,
    retry: 1,
  });
  const latestItems = useMemo(() => {
    const source = latestArchive?.length ? latestArchive : available;
    const seen = new Set();
    return source
      .filter((item) => {
        const key = itemKey(item);
        if (!key || seen.has(key) || continueKeys.has(key)) return false;
        seen.add(key);
        return catalog.includes(item);
      })
      .slice(0, 20);
  }, [latestArchive, available, continueKeys, catalog]);
  const latestKeys = useMemo(
    () => new Set(latestItems.map(itemKey).filter(Boolean)),
    [latestItems]
  );

  const rows = useMemo(() => {
    const sections = (bootstrap?.rows || [])
      .filter(row => !HIDDEN_SECTION_TYPES.has(String(row?.section_type || "")))
      .map(row => ({...row, items: (row.items || []).filter(catalog.includes)}));
    const result = normalizeRows(sections, filterMediaType, new Set(Array.from(continueKeys).concat(Array.from(latestKeys))));
    const used = new Set([...continueKeys, ...latestKeys, ...result.flatMap(row => row.items.map(itemKey))]);
    const extra = available.filter(item => !used.has(itemKey(item)));
    for (let i = 0; i < extra.length; i += 20) {
      const chunk = extra.slice(i, i + 20);
      // Anche la coda corta resta una sezione visibile (v2.40.0).
      if (chunk.length) result.push({key: "studio-" + i, name: i ? "Altri titoli" : "Da guardare", items: chunk});
    }
    return result;
  }, [catalog, available, bootstrap?.rows, filterMediaType, continueKeys, latestKeys]);

  const hasHero = !!hero;
  if (typeof window !== "undefined") window.__flixitHomeHero = hero;
  const hasReadyRows = rows.length > 0 || continueItems.length > 0 || latestItems.length > 0;
  const hasReadyHome = hasHero || hasReadyRows;
  const continueTitle = username ? `${username}, continua a guardare:` : "Continua a guardare:";

  // «Solo le mie piattaforme»: nelle file restano i titoli che sono sui miei abbonamenti.
  const myPlatforms = useUserFeatures((st) => st.platforms);
  const onlyMine = useUserFeatures((st) => st.onlyMine) && myPlatforms.length > 0;
  const [, providersTick] = useState(0);
  useEffect(() => {
    if (!onlyMine) return undefined;
    requestProviders([
      ...rows.flatMap((row) => (row.items || []).map((item) => platformKey(item?.type || item?.media_type, item?.id || item?.tmdbId))),
      ...latestItems.map((item) => platformKey(item?.type || item?.media_type, item?.id || item?.tmdbId)),
    ]);
    return onProviders(() => providersTick((n) => n + 1));
  }, [onlyMine, rows, latestItems]);
  const shownLatestItems = !onlyMine ? latestItems : latestItems.filter((item) => {
    const names = providersOf(platformKey(item?.type || item?.media_type, item?.id || item?.tmdbId));
    return !!names && names.some((name) => myPlatforms.includes(name));
  });
  const allShownRows = !onlyMine ? rows : rows
    .map((row) => ({
      ...row,
      items: (row.items || []).filter((item) => {
        if (item?.coming?.platform) return myPlatforms.includes(item.coming.platform);
        const names = providersOf(platformKey(item?.type || item?.media_type, item?.id || item?.tmdbId));
        return !!names && names.some((name) => myPlatforms.includes(name));
      }),
    }))
    .filter((row) => row.items.length >= 1);

  // File disegnate a scaglioni: subito le prime quattro e quelle che il telefono mette in alto
  // (mobile-home-reference.css le riordina con `order`), le altre a gruppi di quattro quando il
  // browser è libero. Stanno tutte sotto la piega: nulla si sposta nello schermo, ma il primo
  // disegno non deve più costruire 15 caroselli in un colpo solo.
  const [rowBudget, setRowBudget] = useState(4);
  const shownRows = useMemo(
    () => allShownRows.filter((row, index) => index < rowBudget || isPriorityRow(row)),
    [allShownRows, rowBudget]
  );
  useEffect(() => {
    if (rowBudget >= allShownRows.length) return undefined;
    // Timer deterministico, non requestIdleCallback: sul telefono carico
    // l'idle veniva rimandato/cancellato a ogni cambio di lunghezza delle
    // file e le sezioni oltre le prime non comparivano mai (niente righe
    // piattaforme/footer raggiungibili). Qui tutte le file montano in ~1 s;
    // a limitare il lavoro restano artwork lazy e mobileNear per fila.
    const id = window.setTimeout(() => setRowBudget((value) => value + 6), 350);
    return () => window.clearTimeout(id);
  }, [rowBudget, allShownRows.length]);

  return (
    <Box
      data-testid="home-page"
      data-home-bootstrap={hasReadyHome ? "ready" : "warming"}
      sx={{
        width: "100%",
        maxWidth: "none",
        mx: 0,
        minHeight: "100vh",
        overflowX: "clip",
        bgcolor: "#09090c",
        fontFamily: 'Inter, \"Helvetica Neue\", Helvetica, Arial, sans-serif',
      }}
    >
      {/* Titolo della pagina per lettori di schermo e motori di ricerca (la home non ne aveva). */}
      <h1 style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", margin: 0 }}>
        Dove guardare film e serie TV in Italia
      </h1>
      {/* Niente key sul titolo: alla rotazione hero il componente resta montato
          e HeroSection fa preload+dissolvenza, senza buco nero da rimontaggio. */}
      {hasHero ? (
        <HeroSection mediaType={currentMediaType} initialHero={hero} />
      ) : catalog.isPending ? (
        <MainLoadingScreen inline />
      ) : (
        <Box role="status" sx={{pt:{xs:14,md:18}, px:"var(--dg-page-gutter)", pb:8, color:"white"}}>
          <Box component="h2" sx={{m:0, fontSize:{xs:24,md:32}, fontWeight:800, letterSpacing:"-.02em"}}>
            {catalog.isError ? "Catalogo temporaneamente non disponibile" : "Nessun titolo disponibile"}
          </Box>
          <Box component="p" sx={{mt:1.5, mb:0, color:"rgba(255,255,255,.76)", fontSize:16, lineHeight:1.55}}>
            {catalog.isError ? "Riprova tra qualche istante." : "I nuovi film e le nuove serie compariranno qui appena saranno pubblicati."}
          </Box>
        </Box>
      )}

      

      {hasReadyRows && (
        <Stack
          spacing={0}
          sx={{
            position: "relative",
            zIndex: 12,
            mt: 0,
            pt: 0,
            pb: { xs: 6, md: 8 },
            bgcolor: "transparent",
            background: "transparent",
            "& > *": { position: "relative" },
          }}
          className="sliders"
          data-testid="home-rows"
        >
          {!filteredPage && continueItems.length > 0 ? (
            <ContinueWatchingRow title={continueTitle} items={continueItems} />
          ) : null}

          {shownLatestItems.length > 0 ? (
            <HomepageSlider rowId="appena-aggiunti" title="Appena aggiunti" items={shownLatestItems} minItems={1} />
          ) : null}

          {!filteredPage && <TelegramBanner />}

          {!filteredPage && <MyPlatformsBar />}



          {shownRows.map((row) =>
            row.section_type === "top10" ? (
              <Top10Row key={row.key} title={row.name} items={row.items} />
            ) : (
              <HomepageSlider key={row.key} rowId={row.key} title={row.name} items={row.items} minItems={1} />
            )
          )}
        </Stack>
      )}
    </Box>
  );
}
