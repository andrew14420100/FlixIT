// @ts-nocheck
/**
 * Pagina di una piattaforma (/piattaforma/netflix) e elenco delle piattaforme (/piattaforme).
 * Ultime uscite, in arrivo, i più visti e i più votati in Italia.
 */
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import VideoItemWithHover from "src/components/VideoItemWithHover";
import { MEDIA_TYPE } from "src/types/Common";
import { API_URL } from "src/pages/detail/detailUtils";
import "./platform-page.css";

const fetchJson = (url) => fetch(API_URL + url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
const LOGO = (path, size = "w154") => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);

function setMeta(title, description) {
  try {
    document.title = title;
    const tag = document.querySelector('meta[name="description"]');
    if (tag) tag.setAttribute("content", description);
  } catch {}
}

function Row({ section }) {
  const items = section.items.filter(useHlsCatalog().includes);
  if (!items.length) return null;
  return (
    <section className="pp-row">
      <h2 className="pp-row__title">{section.title}</h2>
      <div className="pp-row__track">
        {items.map((item) => (
          <div className="pp-row__item" key={item.type + "-" + item.id}>
            <VideoItemWithHover video={item} mediaType={item.type === "tv" ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie} suppressHover />
          </div>
        ))}
      </div>
    </section>
  );
}

export function Component() {
  const { slug } = useParams();
  const { data, isPending, isError } = useQuery({ queryKey: ["platform-page", slug], queryFn: () => fetchJson(`/api/public/platform/${slug}`), staleTime: 30 * 60 * 1000 });

  useEffect(() => {
    if (data?.name) {
      setMeta(`Novità su ${data.name} in Italia: film e serie da vedere | doveguardarlo`,
        `Cosa c'è di nuovo su ${data.name} questa settimana: ultime uscite, titoli in arrivo con data e orario, i più visti e i più votati in Italia.`);
    }
  }, [data?.name]);

  return (
    <main className="pp" data-testid="platform-page">
      <nav className="pp-crumbs"><Link to="/piattaforme">Piattaforme</Link><span aria-hidden="true">›</span><span>{data?.name || ""}</span></nav>
      <header className="pp-head">
        {data?.logo ? <img className="pp-head__logo" src={LOGO(data.logo, "w300")} alt="" /> : <span className="pp-head__logo pp-head__logo--ph" />}
        <div>
          <h1 className="pp-head__title">{data?.name ? `Novità su ${data.name}` : "Piattaforma"}</h1>
          <p className="pp-head__sub">{data?.name ? `Film e serie su ${data.name} in Italia: cosa è appena uscito, cosa arriva e cosa guardano tutti.` : ""}</p>
        </div>
      </header>
      {isPending ? <div className="pp-loading">Caricamento…</div> : null}
      {isError ? <div className="pp-loading">Impossibile caricare questa piattaforma.</div> : null}
      {(data?.sections || []).map((section) => <Row key={section.key} section={section} />)}
      <PlatformLinks current={slug} />
    </main>
  );
}

export function PlatformLinks({ current = "" }) {
  const { data } = useQuery({ queryKey: ["platform-pages"], queryFn: () => fetchJson("/api/public/platforms/pages"), staleTime: Infinity });
  const { data: logos } = useQuery({ queryKey: ["platform-logos"], queryFn: () => fetchJson("/api/public/platforms"), staleTime: Infinity });
  const logoOf = (name) => (logos?.items || []).find((p) => p.name === name)?.logo;
  return (
    <section className="pp-links">
      <h2 className="pp-row__title">{current ? "Altre piattaforme" : "Tutte le piattaforme"}</h2>
      <div className="pp-links__grid">
        {(data?.items || []).filter((p) => p.slug !== current).map((p) => (
          <Link key={p.slug} to={`/piattaforma/${p.slug}`} className="pp-link">
            {logoOf(p.name) ? <img src={LOGO(logoOf(p.name), "w92")} alt="" /> : <span className="pp-link__ph">{p.name[0]}</span>}
            <span>{p.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function PlatformsIndex() {
  useEffect(() => { setMeta("Piattaforme di streaming in Italia: novità e catalogo | doveguardarlo", "Netflix, Prime Video, Disney+, Apple TV, HBO Max, NOW e le altre: le novità di ogni piattaforma di streaming in Italia."); }, []);
  return (
    <main className="pp" data-testid="platforms-index">
      <header className="pp-head">
        <div>
          <h1 className="pp-head__title">Piattaforme di streaming</h1>
          <p className="pp-head__sub">Scegli una piattaforma per vedere le ultime uscite, cosa arriva e cosa guardano tutti in Italia.</p>
        </div>
      </header>
      <PlatformLinks />
    </main>
  );
}
