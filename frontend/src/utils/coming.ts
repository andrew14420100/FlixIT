// @ts-nocheck
/** «In arrivo!»: data di uscita sulle piattaforme ufficiali, letta dal campo `coming` dei titoli. */
const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const SHORT = ["GEN", "FEB", "MAR", "APR", "MAG", "GIU", "LUG", "AGO", "SET", "OTT", "NOV", "DIC"];
const DAYS = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];

function parts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  return { d, diff, year: Number(m[1]) };
}

/** Vero quando l'orario di uscita è passato. Il titolo resta in «In arrivo!» finché il sito
 *  non verifica che la piattaforma l'ha davvero aggiunto: lo decide il server. */
export function comingOut(c) {
  if (!c) return false;
  if (c.out) return true;
  const at = Date.parse(c.at || "");
  return Number.isFinite(at) && Date.now() >= at;
}

export function comingOf(item) {
  const c = item?.coming;
  return c && c.date && c.platform ? c : null;
}

function isToday(c) {
  const p = c && parts(c.date);
  return !!p && p.diff <= 0;
}

/** «Oggi», «Domani», oppure «12 dicembre». */
export function comingDay(iso) {
  const p = parts(iso);
  if (!p) return "";
  if (p.diff <= 0) return "oggi";
  if (p.diff === 1) return "domani";
  const sameYear = p.year === new Date().getFullYear();
  return `${p.d.getDate()} ${MONTHS[p.d.getMonth()]}${sameYear ? "" : " " + p.year}`;
}

/** «venerdì 12 dicembre 2026». */
export function comingLongDate(iso) {
  const p = parts(iso);
  if (!p) return "";
  return `${DAYS[p.d.getDay()]} ${p.d.getDate()} ${MONTHS[p.d.getMonth()]} ${p.year}`;
}

/** Etichetta corta per la copertina: «OGGI», «DOMANI», «12 DIC». */
export function comingBadge(item) {
  const c = comingOf(item);
  const p = c && parts(c.date);
  if (!p) return null;
  const time = c.time ? " · " + c.time : "";
  if (comingOut(c)) return "USCITO";
  if (p.diff <= 0) return "OGGI" + time;
  if (p.diff === 1) return "DOMANI" + time;
  return `${p.d.getDate()} ${SHORT[p.d.getMonth()]}${time}`;
}

/** «ARRIVA OGGI SU NETFLIX alle 09:00» / «La stagione 3 arriva su Netflix il 12 dicembre alle 09:00». */
export function comingSentence(c) {
  if (!c) return "";
  const time = c.time ? ` alle ${c.time}` : "";
  if (comingOut(c)) {
    const p = parts(c.date);
    const since = p && p.diff === 0 ? "da oggi" : `dal ${comingDay(c.date)}`;
    return `Uscito su ${c.platform} ${since}${c.time ? ` (ore ${c.time})` : ""}: lo stiamo aggiungendo al sito`;
  }
  const season = c.what === "stagione" && c.season ? ` (stagione ${c.season})` : "";
  if (isToday(c)) return `ARRIVA OGGI SU ${String(c.platform).toUpperCase()}${time}${season}`;
  const day = comingDay(c.date);
  const when = day === "domani" ? "domani" : `il ${day}`;
  const head = c.what === "stagione" && c.season ? `La stagione ${c.season} arriva su ${c.platform}` : `Arriva su ${c.platform}`;
  return `${head} ${when}${time}`;
}

export { isToday as comingIsToday };

export function platformLogoUrl(c, size = "w92") {
  return c?.platform_logo ? `https://image.tmdb.org/t/p/${size}${c.platform_logo}` : null;
}
