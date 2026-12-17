// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import DownloadRoundedIcon from "@mui/icons-material/DownloadRounded";
import LockRoundedIcon from "@mui/icons-material/LockRounded";
import CircularProgress from "@mui/material/CircularProgress";
import { useCurrentUser } from "src/hooks/useCurrentUser";
import { useAuthModal } from "src/store/authModal";
import { EARLY_LABEL_UNLIMITED, fetchDownloadOptions, isEarlyAccessActive, planEntitlements, requestDownload } from "src/utils/premiumAccess";
import "./download-button.css";

const FALLBACK = [2160,1440,1080,720].map((height)=>({height,label:height===2160?"4K UHD MKV":height===1440?"2K":`${height}p`,available:true,allowed:false,locked_reason:height===2160?"Disponibile con Unlimited Cinema":height===1440?"Disponibile con Unlimited":"Incluso in Pro e Unlimited",required_plan:height===2160?"unlimited_cinema":height===1440?"unlimited":"pro"}));
const sizeLabel=(bytes)=>bytes?`${(bytes/1024**3).toFixed(bytes>=1024**3?1:2)} GB`:"";

export default function DownloadButton({mediaType,tmdbId,season,episode,title="",earlyUntil=null,variant="hero",onError=null}){
 const {user}=useCurrentUser(); const openAuthModal=useAuthModal((s)=>s.openModal);
 const [open,setOpen]=useState(false); const [options,setOptions]=useState(null); const [loading,setLoading]=useState(false);
 const [busyHeight,setBusyHeight]=useState(null); const [error,setError]=useState(""); const wrapRef=useRef(null);
 const ent=planEntitlements(user||null); const earlyLocked=isEarlyAccessActive(earlyUntil)&&!ent.earlyAccess;
 const allowed=ent.downloadAllowed&&!earlyLocked;
 const label=variant==="episode"||variant==="player"?"":`Scarica${ent.downloadMaxLabel?` fino a ${ent.downloadMaxLabel}`:""}`;
 useEffect(()=>{if(!open)return undefined;const close=(e)=>{if(!wrapRef.current?.contains(e.target))setOpen(false)};const esc=(e)=>e.key==="Escape"&&setOpen(false);document.addEventListener("mousedown",close);document.addEventListener("keydown",esc);return()=>{document.removeEventListener("mousedown",close);document.removeEventListener("keydown",esc)}},[open]);
 const toggle=async(event)=>{event.preventDefault();event.stopPropagation();const next=!open;setOpen(next);setError("");if(next&&!options&&!loading){setLoading(true);try{const data=await fetchDownloadOptions({mediaType,tmdbId,season,episode});setOptions(data.options)}catch(e){setOptions(FALLBACK);setError(e?.message||"Qualità non verificate: riprova")}finally{setLoading(false)}}};
 const choose=async(option)=>{if(!option.available)return;if(!option.allowed){if(!user)openAuthModal("login");window.location.assign(option.upsell_url||"/premium");return}setBusyHeight(option.height);setError("");try{await requestDownload({mediaType,tmdbId,season,episode,qualityHeight:option.height});setOpen(false)}catch(e){if(e?.upsellUrl){window.location.assign(e.upsellUrl);return}const m=e?.message||"Download non disponibile";setError(m);onError?.(m)}finally{setBusyHeight(null)}};
 return <span ref={wrapRef} className={`dg-download-wrap dg-download-wrap--${variant}`}>
  <button type="button" className={`dg-download dg-download--${variant}${allowed?"":" is-locked"}`} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label={`Scarica ${title}: scegli qualità`.trim()} title={error||`Scarica ${title}`.trim()} data-testid={variant==="episode"?"episode-download":variant==="player"?"player-download":"detail-download"}>
   {allowed?<DownloadRoundedIcon aria-hidden="true"/>:<LockRoundedIcon aria-hidden="true"/>}{label?<span>{label}</span>:null}<span aria-hidden="true" className="dg-download__chevron">⌄</span></button>
  {open?<span className={`dg-download-menu dg-download-menu--${variant}`} role="menu" aria-label="Qualità download" data-testid="download-quality-menu">
   <span className="dg-download-menu__title">Scarica in qualità</span>
   {loading?<span className="dg-download-menu__loading"><CircularProgress size={18} sx={{color:"#fff"}}/> Verifico i file disponibili…</span>:null}
   {(options||[]).map((option)=><button key={option.height} type="button" role="menuitem" disabled={!option.available||busyHeight!==null} onClick={()=>choose(option)} className={`dg-download-option${option.allowed?"":" is-locked"}${!option.available?" is-unavailable":""}`} data-testid={`download-quality-${option.height}`}>
     <span className="dg-download-option__main"><strong>{option.label}</strong><small>{option.available?(option.allowed?(sizeLabel(option.size_bytes)||"Pronto da scaricare"):option.locked_reason):option.locked_reason}</small></span>
     {busyHeight===option.height?<CircularProgress size={18} sx={{color:"#fff"}}/>:option.allowed?<DownloadRoundedIcon aria-hidden="true"/>:<LockRoundedIcon aria-hidden="true"/>}
    </button>)}
   <span className="dg-download-menu__note">Unlimited include fino a 2K. Il 4K UHD MKV originale richiede Unlimited Cinema attivo.</span>
   {error?<span className="dg-download-menu__error" role="alert">{error}</span>:null}
  </span>:null}
  {!open&&error?<span className={`dg-download-error dg-download-error--${variant}`} role="alert">{error}</span>:null}
 </span>;
}
