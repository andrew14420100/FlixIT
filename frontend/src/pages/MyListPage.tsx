// @ts-nocheck
import useHlsCatalog from "src/hooks/useHlsCatalog";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import useMediaQuery from "@mui/material/useMediaQuery";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CircularProgress from "@mui/material/CircularProgress";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import HorizontalCard from "src/components/HorizontalCard";
import useAutomaticMediaAssets from "src/hooks/useAutomaticMediaAssets";
import { MEDIA_TYPE } from "src/types/Common";

import { API_ENDPOINT_URL } from "src/constant";
import { API_URL } from "./detail/detailUtils";
import { guestId, libraryHeaders, toListEntry, fetchMyList } from "src/utils/userLibrary";

function MobileListRow({ content }) {
  const navigate = useNavigate();
  const type = content.type === "tv" ? MEDIA_TYPE.Tv : MEDIA_TYPE.Movie;
  const assets = useAutomaticMediaAssets({ ...content, id: content.tmdbId }, type, true);
  const poster = assets?.poster_path || content.poster_path || "";
  const year = String(content.release_date || content.first_air_date || "").slice(0, 4);
  return (
    <Box onClick={() => navigate(`/browse/${content.type}/${content.tmdbId}`)} sx={{ display:"grid", gridTemplateColumns:"58px minmax(0,1fr) 28px", gap:"10px", alignItems:"center", minHeight:88, py:"7px", borderBottom:"1px solid rgba(255,255,255,.07)", cursor:"pointer" }}>
      <Box sx={{ width:58, height:82, bgcolor:"#161616", borderRadius:"3px", overflow:"hidden" }}>
        {poster ? <Box component="img" src={poster} alt={content.title} sx={{ width:"100%", height:"100%", objectFit:"cover", display:"block" }} /> : null}
      </Box>
      <Box sx={{ minWidth:0 }}>
        <Typography noWrap sx={{ fontSize:13.5, fontWeight:700, color:"#fff" }}>{content.title}</Typography>
        <Typography sx={{ mt:.4, fontSize:11, color:"rgba(255,255,255,.55)" }}>{content.type === "tv" ? "Serie TV" : "Film"}{year ? ` · ${year}` : ""}</Typography>
      </Box>
      <MoreHorizIcon sx={{ fontSize:19, color:"rgba(255,255,255,.7)" }} />
    </Box>
  );
}

async function fetchLikes(signal) {
  const response = await fetch(API_URL + "/api/user/likes/" + guestId(), {signal, headers:libraryHeaders(), cache:"no-store"});
  if (!response.ok) throw new Error("Mi piace");
  const rows = (await response.json()).items || [];
  const items = rows.sort((a,b) => String(b.liked_at).localeCompare(String(a.liked_at))).map(toListEntry);
  let index = 0;
  async function fill() {
    while (index < items.length && !signal.aborted) {
      const entry = items[index++];
      entry.title = (entry.type === "tv" ? "Serie " : "Film ") + entry.tmdbId;
      try {
        const res = await fetch(API_ENDPOINT_URL + "/" + entry.type + "/" + entry.tmdbId + "?language=it-IT", {signal});
        if (!res.ok) continue;
        const data = await res.json();
        Object.assign(entry, {title:data.title || data.name || entry.title, poster_path:data.poster_path, backdrop_path:data.backdrop_path});
      } catch { /* Il titolo rimane raggiungibile anche se TMDB non risponde. */ }
    }
  }
  await Promise.all(Array.from({length:5}, fill));
  return items;
}

export async function loader() { return null; }

export function Component() {
  const [likes, setLikes] = useState(false);
  const catalog = useHlsCatalog();
  const [saved, setMyList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState("all");
  const isMobile = useMediaQuery("(max-width:899px)");

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setIsLoading(true);
    setLoadError(false);
    (likes ? fetchLikes(controller.signal) : fetchMyList())
      .then((items) => { if (alive) setMyList(items); })
      .catch(() => { if (alive) setLoadError(true); })
      .finally(() => { if (alive) setIsLoading(false); });
    return () => { alive = false; controller.abort(); };
  }, [likes]);

  const switcher = <div className="lh-island saved-tabs">
    {["Salvati","Mi piace"].map((label,i) => <button key={label} type="button" aria-pressed={likes === !!i}
      onClick={() => {setTab("all"); setLikes(!!i);}}>{label}</button>)}
  </div>;

  const myList = saved.filter(catalog.includes);
  const filtered = myList.filter((x) => tab === "all" || x.type === tab);

  if (isMobile) {
    return (
      <Box data-testid="my-list-page" sx={{ minHeight:"100vh", bgcolor:"#09090c", pt:"94px", pb:"80px", px:{xs:"18px",sm:"var(--dg-page-gutter)"}, color:"#fff" }}>
        <Typography sx={{ fontSize:24, fontWeight:800, mb:1.8 }}>La mia lista</Typography>
      {switcher}
        <Box sx={{ display:"flex", gap:2.5, borderBottom:"1px solid rgba(255,255,255,.08)", mb:1 }}>
          {[['all','Tutti'],['movie','Film'],['tv','Serie TV']].map(([key,label]) => (
            <Box key={key} component="button" onClick={() => setTab(key)} sx={{ position:"relative", border:0, bgcolor:"transparent", color:tab===key?'#fff':'rgba(255,255,255,.58)', px:0, pb:1, fontSize:12.5, fontWeight:600, cursor:"pointer", '&::after': tab===key ? { content:'""', position:'absolute', left:0, right:0, bottom:0, height:'2px', bgcolor:'#e50914' } : {} }}>{label}</Box>
          ))}
        </Box>
        {isLoading ? <Box sx={{ py:8, display:"grid", placeItems:"center" }}><CircularProgress size={28} sx={{ color:'#e50914' }} /></Box> : filtered.length === 0 ? <Typography data-testid="my-list-empty" sx={{ py:6, color:'rgba(255,255,255,.5)', fontSize:13 }}>{loadError ? "Non riusciamo a caricare la lista. Riprova tra poco." : likes ? "Qui troverai i titoli a cui metti Mi piace." : "La tua lista è vuota: salva un titolo con il segno + nella sua pagina."}</Typography> : filtered.map((content) => <MobileListRow key={`${content.type}-${content.tmdbId}`} content={content} />)}
      </Box>
    );
  }

  return (
    <Box data-testid="my-list-desktop" sx={{ pt: "112px", px: { xs: 2.5, md: 5 }, pb: 10, minHeight: "100vh", bgcolor: "transparent" }}>
      <Typography component="h1" sx={{ color: "#fff", fontWeight: 800, letterSpacing: "-0.025em", fontSize: { xs: 26, md: 32 }, mb: 4 }}>La mia lista</Typography>
      {switcher}
      {isLoading ? <Box sx={{ display: "flex", justifyContent: "center", py: 10 }}><CircularProgress sx={{ color: "#e50914" }} /></Box> : myList.length === 0 ? <Box className="fx-empty"><Typography data-testid="my-list-empty" sx={{ color: "rgba(235,235,245,.64)", fontSize: 16, fontWeight: 600 }}>{loadError ? "Non riusciamo a caricare la lista. Riprova tra poco." : likes ? "Qui troverai i titoli a cui metti Mi piace." : "La tua lista è vuota: salva un titolo con il segno + nella sua pagina."}</Typography></Box> : <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>{myList.map((content, index) => <HorizontalCard key={`${content.type}-${content.tmdbId}`} content={content} index={index} totalCards={myList.length} />)}</Box>}
    </Box>
  );
}

Component.displayName = "MyListPage";
