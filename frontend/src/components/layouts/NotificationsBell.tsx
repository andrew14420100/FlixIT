// @ts-nocheck
/**
 * Centro notifiche di doveguardarlo (home e pannello admin, stessa campanella).
 * Gerarchia chiara: testata con stato e chiusura, poi le azioni (filtro
 * Tutte/Da leggere e «Segna tutto come letto» come azione principale),
 * la scheda dell'ultima versione del sito e i messaggi personali con le
 * non lette per prime. Tempo trascorso sempre aggiornato.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import Popover from "@mui/material/Popover";
import NotificationsRoundedIcon from "@mui/icons-material/NotificationsRounded";
import NotificationsNoneRoundedIcon from "@mui/icons-material/NotificationsNoneRounded";
import ConfirmationNumberRoundedIcon from "@mui/icons-material/ConfirmationNumberRounded";
import CampaignRoundedIcon from "@mui/icons-material/CampaignRounded";
import LockResetRoundedIcon from "@mui/icons-material/LockResetRounded";
import NewReleasesRoundedIcon from "@mui/icons-material/NewReleasesRounded";
import DoneAllRoundedIcon from "@mui/icons-material/DoneAllRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import {
  RELEASE_LINK,
  visibleChanges,
  visibleReleases,
  RELEASE_SEEN_EVENT,
  markReleasesRead,
  openReleaseNotes,
  readReleaseVersions,
} from "src/config/release";
import "./notifications.css";

const KINDS = {
  version: { Icon: NewReleasesRoundedIcon, tone: "red", label: "Aggiornamento" },
  ticket_reply: { Icon: ConfirmationNumberRoundedIcon, tone: "blue", label: "Richiesta" },
  ticket_status: { Icon: ConfirmationNumberRoundedIcon, tone: "blue", label: "Richiesta" },
  ticket_new: { Icon: ConfirmationNumberRoundedIcon, tone: "blue", label: "Richiesta" },
  ticket_message: { Icon: ConfirmationNumberRoundedIcon, tone: "blue", label: "Richiesta" },
  notice: { Icon: CampaignRoundedIcon, tone: "amber", label: "Avviso" },
  password_reset: { Icon: LockResetRoundedIcon, tone: "violet", label: "Account" },
};
const FALLBACK_KIND = { Icon: CampaignRoundedIcon, tone: "amber", label: "Avviso" };

function toTime(iso) {
  const time = Date.parse(iso || "");
  return Number.isFinite(time) ? time : 0;
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Tempo trascorso in italiano: "adesso", "5 min fa", "2 ore fa", "ieri alle 16:20", "3 giorni fa"... */
export const timeAgo = (iso, now = Date.now()) => {
  const time = toTime(iso);
  if (!time) return "";
  const seconds = Math.max(0, (now - time) / 1000);
  if (seconds < 45) return "adesso";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "1 min fa" : minutes + " min fa";
  const hours = Math.floor(minutes / 60);
  const date = new Date(time);
  const today = new Date(now);
  if (hours < 24 && sameDay(date, today)) return hours === 1 ? "1 ora fa" : hours + " ore fa";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const clock = date.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  if (sameDay(date, yesterday)) return "ieri alle " + clock;
  const days = Math.floor(seconds / 86400);
  if (days < 7) return days <= 1 ? "1 giorno fa" : days + " giorni fa";
  const weeks = Math.floor(days / 7);
  if (days < 30) return weeks === 1 ? "1 settimana fa" : weeks + " settimane fa";
  return date.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
};

function fullDate(iso) {
  const time = toTime(iso);
  if (!time) return "";
  return new Date(time).toLocaleString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
}


/** Orologio condiviso: aggiorna i "x min fa" senza ricaricare la pagina. */
function useNow(intervalMs) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    const onFocus = () => setNow(Date.now());
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [intervalMs]);
  return now;
}

/** Toglie i ** del grassetto usati nelle note di versione. */
function plainText(text) {
  return String(text || "").replace(/\*\*/g, "");
}

// Compatibilita' con chi importava lo stile del vecchio pannello.
export const bellPaperSx = {};

/** Messaggi personali: prima le non lette, poi dal più recente. */
export function sortPersonalNotifications(items) {
  return [...(items || [])].sort((a, b) => {
    if (Boolean(a.read) !== Boolean(b.read)) return a.read ? 1 : -1;
    return toTime(b.created_at) - toTime(a.created_at);
  });
}

/** Conteggi del centro: le versioni del sito valgono come una sola scheda. */
export function notificationCounts(items, unread) {
  const list = items || [];
  const hasRelease = list.some((item) => item.type === "version");
  return {
    total: list.filter((item) => item.type !== "version").length + (hasRelease ? 1 : 0),
    unread: Math.max(0, Number(unread || 0)),
  };
}

// Campanella condivisa (sito + admin). onOpenLink decide dove porta una notifica.
export function BellPopover({ items, unread, markRead, onOpenLink, testId = "notifications", footer = null }) {
  const [anchor, setAnchor] = useState(null);
  const [filter, setFilter] = useState("all"); // "all" | "unread"
  const now = useNow(anchor ? 15000 : 60000);
  const count = Math.max(0, Number(unread || 0));
  const open = Boolean(anchor);

  // Piccola scossa della campanella quando arriva una nuova notifica.
  const [ring, setRing] = useState(false);
  const lastCount = useRef(count);
  useEffect(() => {
    if (count > lastCount.current) {
      setRing(true);
      const timer = window.setTimeout(() => setRing(false), 1200);
      lastCount.current = count;
      return () => window.clearTimeout(timer);
    }
    lastCount.current = count;
    return undefined;
  }, [count]);

  // Le versioni del sito diventano una sola scheda; il resto sono messaggi personali.
  const releaseItems = useMemo(() => (items || []).filter((item) => item.type === "version"), [items]);
  const personalAll = useMemo(
    () => sortPersonalNotifications((items || []).filter((item) => item.type !== "version")),
    [items]
  );
  const latestReleaseAll = releaseItems[0] || null;
  const olderUnread = releaseItems.slice(1).filter((item) => !item.read).length;
  const counts = notificationCounts(items, unread);
  const onlyUnread = filter === "unread";
  const latestRelease = latestReleaseAll && (!onlyUnread || !latestReleaseAll.read) ? latestReleaseAll : null;
  const personal = onlyUnread ? personalAll.filter((item) => !item.read) : personalAll;
  const nothingToShow = !latestRelease && personal.length === 0;

  const openItem = (item) => {
    if (!item.read) markRead([item.id]);
    setAnchor(null);
    onOpenLink(item.link, item);
  };

  const BellIcon = count ? NotificationsRoundedIcon : NotificationsNoneRoundedIcon;

  return (
    <>
      <button
        type="button"
        className={"nb-bell" + (count ? " has-unread" : "") + (ring ? " is-ringing" : "") + (open ? " is-open" : "")}
        onClick={(event) => setAnchor(event.currentTarget)}
        aria-label={count ? "Notifiche, " + count + " non lette" : "Notifiche"}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={testId + "-bell"}
      >
        <BellIcon className="nb-bell__icon" />
        {count ? (
          <span className="nb-bell__badge" data-testid={testId + "-badge"}>{count > 99 ? "99+" : count}</span>
        ) : null}
      </button>

      <Popover
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        transitionDuration={{ enter: 0, exit: 280 }}
        TransitionProps={{ onEnter: (node) => node?.classList?.remove("nb-paper--out"), onExit: (node) => node?.classList?.add("nb-paper--out") }}
        PaperProps={{ className: "nb-paper", "data-testid": testId + "-menu", role: "dialog", "aria-label": "Centro notifiche" }}
      >
        <div className="nb">
          <header className="nb__head">
            {/* Chip gradiente inline: testata evidente stile home anche se
                un foglio globale dovesse vincere sulle classi nb-*. */}
            <span aria-hidden="true" data-testid={testId + "-head-icon"} style={{ flex: "none", width: 48, height: 48, borderRadius: 16, display: "grid", placeItems: "center", color: "#fff", background: "linear-gradient(135deg,#ff3d4f,#e50914 55%,#a8127f)", boxShadow: "0 12px 32px rgba(229,9,20,.5), inset 0 1px 0 rgba(255,255,255,.4)" }}>
              <NotificationsRoundedIcon sx={{ fontSize: 26 }} />
            </span>
            <div className="nb__heading" style={{ flex: 1 }}>
              <h2 className="nb__title">Centro notifiche</h2>
              <span className={"nb__status" + (count ? " is-unread" : "")}>
                {count ? (count === 1 ? "1 da leggere" : count + " da leggere") : "Hai letto tutto"}
              </span>
            </div>
            <button
              type="button"
              className="nb__close"
              onClick={() => setAnchor(null)}
              aria-label="Chiudi le notifiche"
              data-testid={testId + "-close"}
            >
              <CloseRoundedIcon sx={{ fontSize: 20 }} />
            </button>
          </header>

          <div className="nb__actions">
            <div className="nb__filter" role="group" aria-label="Mostra notifiche">
              <button
                type="button"
                className={!onlyUnread ? "is-active" : ""}
                aria-pressed={!onlyUnread}
                onClick={() => setFilter("all")}
                data-testid={testId + "-filter-all"}
              >
                Tutte <span>{counts.total}</span>
              </button>
              <button
                type="button"
                className={onlyUnread ? "is-active" : ""}
                aria-pressed={onlyUnread}
                onClick={() => setFilter("unread")}
                data-testid={testId + "-filter-unread"}
              >
                Da leggere <span>{counts.unread}</span>
              </button>
            </div>
            {count ? (
              <button
                type="button"
                className="nb__readall"
                onClick={() => { markRead(null); setFilter("all"); }}
                data-testid={testId + "-mark-all"}
              >
                <DoneAllRoundedIcon sx={{ fontSize: 18 }} />
                Segna tutto come letto
              </button>
            ) : null}
          </div>

          <div className="nb__scroll">
            {latestRelease ? (
              <section className="nb__section" aria-label="Novità del sito">
                <h3 className="nb__section-title">Novità del sito</h3>
                <button
                  type="button"
                  className={"nb-release" + (latestRelease.read ? "" : " is-unread")}
                  onClick={() => openItem(latestRelease)}
                  data-testid={"notification-" + latestRelease.id}
                  data-read={latestRelease.read ? "true" : "false"}
                >
                  <span className="nb-release__top">
                    <span className="nb-release__badge"><NewReleasesRoundedIcon sx={{ fontSize: 16 }} />Versione {latestRelease.version}</span>
                    {!latestRelease.read ? <span className="nb-release__new">Nuova</span> : null}
                    <time className="nb-release__time" dateTime={latestRelease.created_at} title={fullDate(latestRelease.created_at)}>{timeAgo(latestRelease.created_at, now)}</time>
                  </span>
                  <span className="nb-release__title">{latestRelease.headline || latestRelease.title}</span>
                  {latestRelease.changes?.length ? (
                    <span className="nb-release__list">
                      {latestRelease.changes.slice(0, 3).map((change) => (
                        <span key={change} className="nb-release__item">{plainText(change)}</span>
                      ))}
                    </span>
                  ) : null}
                  <span className="nb-release__more">
                    Leggi le novità<ChevronRightRoundedIcon sx={{ fontSize: 18 }} />
                  </span>
                </button>
                {olderUnread > 0 ? (
                  <p className="nb__older">
                    {olderUnread === 1 ? "C'è un altro aggiornamento" : "Ci sono altri " + olderUnread + " aggiornamenti"} da leggere nelle novità.
                  </p>
                ) : null}
              </section>
            ) : null}

            <section className="nb__section" aria-label={latestReleaseAll ? "Per te" : "Messaggi"}>
              <h3 className="nb__section-title">{latestReleaseAll ? "Per te" : "Messaggi"}</h3>
              {personal.length === 0 ? (
                <div className="nb__empty" data-testid={testId + "-empty"}>
                  <span className="nb__empty-icon"><DoneAllRoundedIcon sx={{ fontSize: 22 }} /></span>
                  <span>
                    {onlyUnread ? (
                      <><b>Niente da leggere.</b> Hai già visto tutti i messaggi per te.</>
                    ) : (
                      <><b>Nessun messaggio per te.</b> Qui arrivano le risposte dell'assistenza e gli avvisi sul tuo account.</>
                    )}
                    {onlyUnread && nothingToShow ? (
                      <button type="button" className="nb__showall" onClick={() => setFilter("all")} data-testid={testId + "-show-all"}>
                        Mostra tutte le notifiche
                      </button>
                    ) : null}
                  </span>
                </div>
              ) : (
                <ul className="nb__list">
                  {personal.map((item, index) => {
                    const kind = KINDS[item.type] || FALLBACK_KIND;
                    const Icon = kind.Icon;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={"nb-item" + (item.read ? "" : " is-unread")}
                          style={{ animationDelay: 0.05 + index * 0.04 + "s" }}
                          onClick={() => openItem(item)}
                          data-testid={"notification-" + item.id}
                          data-read={item.read ? "true" : "false"}
                        >
                          <span className={"nb-item__icon is-" + kind.tone} aria-hidden="true"><Icon sx={{ fontSize: 20 }} /></span>
                          <span className="nb-item__body">
                            <span className="nb-item__title">{item.title}</span>
                            {item.body ? <span className="nb-item__text">{item.body}</span> : null}
                            <span className="nb-item__meta">
                              {!item.read ? <span className="nb-item__new">Nuova</span> : null}
                              <span>{kind.label}</span>
                              <span aria-hidden="true">·</span>
                              <time dateTime={item.created_at} title={fullDate(item.created_at)}>{timeAgo(item.created_at, now)}</time>
                            </span>
                          </span>
                          <span className="nb-item__side" aria-hidden="true">
                            {!item.read ? <span className="nb-item__dot" /> : null}
                            <ChevronRightRoundedIcon className="nb-item__chev" sx={{ fontSize: 19 }} />
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {footer ? (
            <footer className="nb__foot">
              <button type="button" className="nb__footbtn" onClick={() => { setAnchor(null); footer.onClick(); }}>
                {footer.label}
                <ChevronRightRoundedIcon sx={{ fontSize: 18 }} />
              </button>
            </footer>
          ) : null}
        </div>
      </Popover>
    </>
  );
}

/** Una notifica per ogni versione del sito, letta/non letta salvata nel browser. */
function useReleaseItems() {
  const [read, setRead] = useState(() => readReleaseVersions());
  useEffect(() => {
    const sync = () => setRead(readReleaseVersions());
    window.addEventListener(RELEASE_SEEN_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(RELEASE_SEEN_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return useMemo(() => visibleReleases().map((release) => {
    const changes = visibleChanges(release).map((change) => change.text);
    return {
    id: "release-" + release.version,
    type: "version",
    version: release.version,
    link: RELEASE_LINK + ":" + release.version,
    title: "doveguardarlo " + release.version + " · " + release.title,
    headline: release.title,
    changes,
    body: plainText(changes[0]),
    created_at: release.releasedAt,
    read: read.has(release.version),
  };
  }), [read]);
}

export default function NotificationsBell({ notifications }) {
  const navigate = useNavigate();
  const releases = useReleaseItems();
  const base = notifications || { items: [], unread: 0, markRead: () => {} };

  const items = useMemo(
    () => [...releases, ...(base.items || [])].sort((a, b) => toTime(b.created_at) - toTime(a.created_at)),
    [releases, base.items]
  );
  // Gli aggiornamenti del sito contano al massimo come una notifica.
  const unread = Number(base.unread || 0) + (releases.some((item) => !item.read) ? 1 : 0);

  const markRead = (ids) => {
    if (ids === null) {
      markReleasesRead(releases.map((item) => item.version));
      base.markRead?.(null);
      return;
    }
    const list = ids || [];
    const releaseIds = list.filter((id) => String(id).startsWith("release-"));
    const own = list.filter((id) => !String(id).startsWith("release-"));
    if (releaseIds.length) markReleasesRead(releaseIds.map((id) => String(id).slice("release-".length)));
    if (own.length) base.markRead?.(own);
  };

  const onOpenLink = (link) => {
    const value = String(link || "");
    if (value.startsWith(RELEASE_LINK)) {
      openReleaseNotes(value.slice(RELEASE_LINK.length + 1) || undefined);
      return;
    }
    navigate(value || "/account");
  };

  return (
    <BellPopover
      items={items}
      unread={unread}
      markRead={markRead}
      onOpenLink={onOpenLink}
      testId="notifications"
      footer={{ label: "Tutte le novità di doveguardarlo", onClick: () => openReleaseNotes() }}
    />
  );
}
