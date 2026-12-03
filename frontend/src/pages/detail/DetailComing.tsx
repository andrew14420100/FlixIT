// @ts-nocheck
/** Pagina del titolo: «In arrivo su Netflix · venerdì 12 dicembre 2026». */
import { useEffect, useState } from "react";
import { API_URL } from "./detailUtils";
import { comingLongDate, comingDay, comingIsToday, comingOut, platformLogoUrl } from "src/utils/coming";
import "src/components/coming.css";
import { useUserFeatures, keyOf } from "src/store/userFeatures";

const SHORT = ["GEN", "FEB", "MAR", "APR", "MAG", "GIU", "LUG", "AGO", "SET", "OTT", "NOV", "DIC"];

export default function DetailComing({ typeSlug, mediaId, title }) {
  const [coming, setComing] = useState(null);
  const { release, telegram, toggleRelease, linkTelegram, load } = useUserFeatures();
  useEffect(() => { load(); }, [load]);
  const following = release.includes(keyOf(typeSlug, mediaId));
  useEffect(() => {
    let alive = true;
    setComing(null);
    if (!mediaId) return undefined;
    fetch(`${API_URL}/api/public/coming-streaming/${typeSlug}/${mediaId}`, { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (alive && data?.coming?.date && data?.coming?.platform) setComing(data.coming); })
      .catch(() => {});
    return () => { alive = false; };
  }, [typeSlug, mediaId]);

  if (!coming) return null;
  const out = comingOut(coming);
  const logo = platformLogoUrl(coming, "w154");
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(coming.date) || [];
  const day = comingDay(coming.date);
  const today = comingIsToday(coming);
  const what = out
    ? `Uscito su ${coming.platform}: lo stiamo aggiungendo al sito`
    : today
    ? `ARRIVA OGGI SU ${String(coming.platform).toUpperCase()}`
    : coming.what === "stagione" && coming.season
      ? `La stagione ${coming.season} arriva su ${coming.platform}`
      : `Arriva su ${coming.platform}`;
  const when = coming.time ? `, alle ${coming.time} (ora italiana)` : "";
  return (
    <section className="dc-coming" data-testid="detail-coming">
      {logo ? <img className="dc-coming__logo" src={logo} alt={coming.platform} /> : (
        <span className="dc-coming__cal" aria-hidden="true"><small>{SHORT[Number(m[2]) - 1] || ""}</small>{Number(m[3]) || ""}</span>
      )}
      <div className="dc-coming__text">
        <span className="dc-coming__eyebrow">{out ? "Appena uscito" : today ? "Oggi" : "In arrivo"}{today && coming.what === "stagione" && coming.season ? ` · stagione ${coming.season}` : ""}</span>
        <span className={"dc-coming__title" + (today && !out ? " is-today" : "")}>{what}{!today && day === "domani" ? " domani" : ""}</span>
        <span className="dc-coming__date">Data di uscita: {comingLongDate(coming.date)}{when}</span>
      </div>
      <div className="dc-coming__actions">
        <button type="button" className={"dc-coming__bell" + (following ? " is-on" : "")} aria-pressed={following}
          onClick={() => toggleRelease({ type: typeSlug, id: mediaId, title })} data-testid="detail-coming-alert">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1z" fill="currentColor" /></svg>
          {following ? "Ti avviseremo" : "Avvisami quando esce"}
        </button>
        {following && !telegram ? (
          <button type="button" className="dc-coming__tg" onClick={linkTelegram}>Ricevi anche su Telegram</button>
        ) : null}
      </div>
    </section>
  );
}
