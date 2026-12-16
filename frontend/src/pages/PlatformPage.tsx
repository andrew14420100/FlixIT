// @ts-nocheck
/**
 * Pagina di una piattaforma (/piattaforma/netflix) e elenco delle piattaforme (/piattaforme).
 * Ultime uscite, in arrivo (con data e orario), i più visti e i più votati in Italia.
 * Tutti i dati arrivano da /api/public/platform/:slug (TMDB, Italia): qui non
 * si inventa nulla e non si filtra col catalogo locale, altrimenti le righe
 * resterebbero quasi vuote — la pagina dice cosa c'è sulla piattaforma.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import VideoItemWithHover from "src/components/VideoItemWithHover";
import { MEDIA_TYPE } from "src/types/Common";
import { API_URL } from "src/pages/detail/detailUtils";
import "./platform-page.css";

const fetchJson = (url) => fetch(API_URL + url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
const LOGO = (path, size = "w154") => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);
const IMG = (path, size) => (path ? (String(path).startsWith("http") ? path : `https://image.tmdb.org/t/p/${size}${path}`) : null);

const SECTION_SUBS = {
  latest: "Appena usciti in Italia, dal più recente.",
  coming: "Prossime uscite con data: segna in lista quelle che aspetti.",
  popular: "Quello che stanno guardando tutti in questo momento.",
  best: "I titoli con i voti più alti, tra quelli con molti voti.",
};

function setMeta(title, description) {
  try {
    document.title = title;
    const tag = document.querySelector('meta[name="description"]');
    if (tag) tag.setAttribute("content", description);
  } catch {}
}

/** Data italiana leggibile da ISO (2026-12-20 -> «sabato 20 dicembre»). */
export function formatComingDate(iso) {
  if (!iso) return "";
  const date = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
}

function detailHref(item) {
  const type = item?.type === "tv" || item?.media_type === "tv" ? "tv" : "movie";
  return `/browse/${type}/${item?.tmdbId || item?.id}`;
}

function Row({ section, platformName }) {
  const items = section.items || [];
  if (!items.length) return null;
  return (
    <section className="pp-row" aria-labelledby={`pp-row-${section.key}`}>
      <div className="pp-row__head">
        <h2 className="pp-row__title" id={`pp-row-${section.key}`}>{section.title}</h2>
        <span className="pp-row__count">{items.length} titoli</span>
      </div>
      {SECTION_SUBS[section.key] ? <p className="pp-row__sub">{SECTION_SUBS[section.key]}</p> : null}
      <div className="pp-row__track">
        {items.map((item) => (
          <div className="pp-row__item" key={item.type + "-" + item.id}>
            <VideoItemWithHover video={item} mediaType={item.type === "tv" ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie} suppressHover platformName={platformName} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** «In arrivo» come elenco datato: poster, titolo, data/orario reali. */
function ComingList({ section, platformName }) {
  const today = new Date().toISOString().slice(0, 10);
  const items = [...(section.items || [])]
    .filter((item) => !item?.coming?.date || item.coming.date >= today)
    .sort((a, b) => String(a?.coming?.date || "").localeCompare(String(b?.coming?.date || "")));
  if (!items.length) return null;
  return (
    <section className="pp-row" aria-labelledby="pp-row-coming">
      <div className="pp-row__head">
        <h2 className="pp-row__title" id="pp-row-coming">{section.title}</h2>
        <span className="pp-row__count">{items.length} titoli</span>
      </div>
      <p className="pp-row__sub">{SECTION_SUBS.coming}</p>
      <ul className="pp-coming">
        {items.map((item) => {
          const coming = item.coming || {};
          const when = [formatComingDate(coming.date), coming.time ? `alle ${coming.time}` : ""]
            .filter(Boolean).join(" ");
          return (
            <li key={item.type + "-" + item.id}>
              <Link className="pp-coming__item" to={detailHref(item)}>
                {item.poster_path
                  ? <img src={IMG(item.poster_path, "w185")} alt="" loading="lazy" decoding="async" />
                  : <span className="pp-coming__ph" aria-hidden="true" />}
                <span className="pp-coming__body">
                  <strong>{item.title || item.name}</strong>
                  <span className="pp-coming__meta">
                    {coming.what ? `${coming.what} · ` : ""}
                    {item.type === "tv" ? "Serie TV" : "Film"}
                    {platformName ? ` su ${platformName}` : ""}
                  </span>
                  {when ? <span className="pp-coming__when">{when}</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Component() {
  const { slug } = useParams();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["platform-page", slug],
    queryFn: () => fetchJson(`/api/public/platform/${slug}`),
    staleTime: 30 * 60 * 1000,
  });

  useEffect(() => {
    if (data?.name) {
      setMeta(`Novità su ${data.name} in Italia: film e serie da vedere | doveguardarlo`,
        `Cosa c'è di nuovo su ${data.name} questa settimana: ultime uscite, titoli in arrivo con data e orario, i più visti e i più votati in Italia.`);
    }
  }, [data?.name]);

  const sections = data?.sections || [];
  const stats = useMemo(() => {
    const unique = new Set();
    let nextComing = null;
    for (const section of sections) {
      for (const item of section.items || []) {
        unique.add(`${item.type}-${item.id}`);
        if (section.key === "coming" && item?.coming?.date
          && item.coming.date >= new Date().toISOString().slice(0, 10)
          && (!nextComing || item.coming.date < nextComing.date)) {
          nextComing = { date: item.coming.date, time: item.coming.time || "", title: item.title || item.name || "" };
        }
      }
    }
    return { total: unique.size, nextComing };
  }, [sections]);

  const heroBackdrop = useMemo(() => {
    const pool = sections.find((s) => s.key === "popular")?.items
      || sections.find((s) => s.key === "latest")?.items || [];
    return IMG(pool.find((item) => item?.backdrop_path)?.backdrop_path, "w1280");
  }, [sections]);

  return (
    <main className="pp" data-testid="platform-page">
      {heroBackdrop ? (
        <div className="pp-hero-bg" aria-hidden="true">
          <img src={heroBackdrop} alt="" decoding="async" />
          <span />
        </div>
      ) : null}
      <nav className="pp-crumbs" aria-label="Percorso">
        <Link to="/piattaforme">Piattaforme</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">{data?.name || ""}</span>
      </nav>
      <header className="pp-head">
        {data?.logo
          ? <span className="pp-head__logo"><img src={LOGO(data.logo, "w300")} alt="" /></span>
          : <span className="pp-head__logo pp-head__logo--ph" aria-hidden="true">{(data?.name || "?")[0]}</span>}
        <div className="pp-head__body">
          <h1 className="pp-head__title">{data?.name ? `Novità su ${data.name}` : "Piattaforma"}</h1>
          <p className="pp-head__sub">
            {data?.name
              ? `Film e serie su ${data.name} in Italia: cosa è appena uscito, cosa arriva e cosa guardano tutti.`
              : ""}
          </p>
          {stats.total ? (
            <ul className="pp-stats" aria-label="In questa pagina">
              <li><strong>{stats.total}</strong> titoli in evidenza</li>
              {sections.map((section) => (
                <li key={section.key}>
                  <strong>{section.items?.length || 0}</strong>{" "}
                  {{ latest: "ultime uscite", coming: "in arrivo", popular: "più visti", best: "più votati" }[section.key] || section.key}
                </li>
              ))}
              {stats.nextComing ? (
                <li className="pp-stats__next">
                  Prossima uscita: <strong>{stats.nextComing.title}</strong>
                  {" · "}{formatComingDate(stats.nextComing.date)}
                  {stats.nextComing.time ? ` alle ${stats.nextComing.time}` : ""}
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      </header>

      {isPending ? (
        <div className="pp-loading" role="status" aria-label="Caricamento della piattaforma">
          <span className="pp-skeleton" aria-hidden="true" />
          <span className="pp-skeleton" aria-hidden="true" />
        </div>
      ) : null}
      {isError ? (
        <div className="pp-state" role="alert">
          <h2>Impossibile caricare questa piattaforma</h2>
          <p>Controlla la connessione e riprova: le altre piattaforme restano qui sotto.</p>
          <button type="button" className="pp-btn" onClick={() => refetch()}>Riprova</button>
        </div>
      ) : null}
      {!isPending && !isError && data && !sections.length ? (
        <div className="pp-state" role="status">
          <h2>Nessun titolo in evidenza per ora</h2>
          <p>Per {data.name} non abbiamo ancora ultime uscite o titoli in arrivo da mostrarti in Italia. Torna tra poco o esplora le altre piattaforme.</p>
          <Link className="pp-btn" to="/archivio">Esplora il catalogo</Link>
        </div>
      ) : null}

      {sections.map((section) => (section.key === "coming"
        ? <ComingList key={section.key} section={section} platformName={data?.name} />
        : <Row key={section.key} section={section} platformName={data?.name} />))}
      <PlatformLinks current={slug} />
    </main>
  );
}

export function PlatformLinks({ current = "" }) {
  const { data } = useQuery({ queryKey: ["platform-pages"], queryFn: () => fetchJson("/api/public/platforms/pages"), staleTime: Infinity });
  const { data: logos } = useQuery({ queryKey: ["platform-logos"], queryFn: () => fetchJson("/api/public/platforms"), staleTime: Infinity });
  const logoOf = (name) => (logos?.items || []).find((p) => p.name === name)?.logo;
  const items = (data?.items || []).filter((p) => p.slug !== current);
  if (!items.length) return null;
  return (
    <section className="pp-links">
      <h2 className="pp-row__title">{current ? "Altre piattaforme" : "Tutte le piattaforme"}</h2>
      <div className="pp-links__grid">
        {items.map((p) => (
          <Link key={p.slug} to={`/piattaforma/${p.slug}`} className="pp-link">
            {logoOf(p.name)
              ? <span className="pp-link__logo"><img src={LOGO(logoOf(p.name), "w92")} alt="" loading="lazy" decoding="async" /></span>
              : <span className="pp-link__ph" aria-hidden="true">{p.name[0]}</span>}
            <span className="pp-link__name">{p.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function PlatformsIndex() {
  const [query, setQuery] = useState("");
  const { data } = useQuery({ queryKey: ["platform-pages"], queryFn: () => fetchJson("/api/public/platforms/pages"), staleTime: Infinity });
  const { data: logos } = useQuery({ queryKey: ["platform-logos"], queryFn: () => fetchJson("/api/public/platforms"), staleTime: Infinity });
  const logoOf = (name) => (logos?.items || []).find((p) => p.name === name)?.logo;
  const all = data?.items || [];
  const needle = query.trim().toLowerCase();
  const items = needle ? all.filter((p) => p.name.toLowerCase().includes(needle)) : all;

  useEffect(() => { setMeta("Piattaforme di streaming in Italia: novità e catalogo | doveguardarlo", "Netflix, Prime Video, Disney+, Apple TV, HBO Max, NOW e le altre: le novità di ogni piattaforma di streaming in Italia."); }, []);
  return (
    <main className="pp" data-testid="platforms-index">
      <header className="pp-head">
        <div className="pp-head__body">
          <h1 className="pp-head__title">Piattaforme di streaming</h1>
          <p className="pp-head__sub">
            Scegli una piattaforma per vedere le ultime uscite, cosa arriva e cosa guardano tutti in Italia.
            {all.length ? ` Sono ${all.length} piattaforme.` : ""}
          </p>
          <label className="pp-search">
            <span className="pp-visually-hidden">Cerca una piattaforma</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cerca una piattaforma…"
              data-testid="platforms-search"
            />
          </label>
        </div>
      </header>
      {items.length ? (
        <div className="pp-links__grid pp-links__grid--index">
          {items.map((p) => (
            <Link key={p.slug} to={`/piattaforma/${p.slug}`} className="pp-link pp-link--index">
              {logoOf(p.name)
                ? <span className="pp-link__logo"><img src={LOGO(logoOf(p.name), "w154")} alt="" loading="lazy" decoding="async" /></span>
                : <span className="pp-link__ph" aria-hidden="true">{p.name[0]}</span>}
              <span className="pp-link__name">{p.name}</span>
              <span className="pp-link__go" aria-hidden="true">Novità ›</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="pp-state" role="status">
          <h2>Nessuna piattaforma con questo nome</h2>
          <p>Prova con un altro nome, per esempio Netflix o Prime Video.</p>
          <button type="button" className="pp-btn" onClick={() => setQuery("")}>Mostra tutte</button>
        </div>
      )}
    </main>
  );
}
