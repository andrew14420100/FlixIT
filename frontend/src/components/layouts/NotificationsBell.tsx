// @ts-nocheck
/**
 * Campanella delle notifiche (sito e pannello admin).
 * Numero delle non lette, notifiche raggruppate per giorno, non lette in evidenza,
 * tempo trascorso sempre aggiornato. Sul sito include una notifica per ogni versione.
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
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import {
  RELEASES,
  RELEASE_LINK,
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

function groupLabel(iso, now) {
  const time = toTime(iso);
  if (!time) return "Meno recenti";
  const date = new Date(time);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(date, today)) return "Oggi";
  if (sameDay(date, yesterday)) return "Ieri";
  if (now - time < 7 * 86400 * 1000) return "Questa settimana";
  return "Meno recenti";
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

// Compatibilita' con chi importava lo stile del vecchio pannello.
export const bellPaperSx = {};

// Campanella condivisa (sito + admin). onOpenLink decide dove porta una notifica.
export function BellPopover({ items, unread, markRead, onOpenLink, testId = "notifications", footer = null }) {
  const [anchor, setAnchor] = useState(null);
  const [filter, setFilter] = useState("all");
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

  const visible = useMemo(
    () => (filter === "unread" ? (items || []).filter((item) => !item.read) : items || []),
    [items, filter]
  );
  const groups = useMemo(() => {
    const out = [];
    visible.forEach((item) => {
      const label = groupLabel(item.created_at, now);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(item);
      else out.push({ label, items: [item] });
    });
    return out;
  }, [visible, now]);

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
        PaperProps={{ className: "nb-paper", "data-testid": testId + "-menu", role: "dialog", "aria-label": "Notifiche" }}
      >
        <div className="nb">
          <div className="nb__glow" aria-hidden="true" />
          <header className="nb__head">
            <div className="nb__heading">
              <h2 className="nb__title">Notifiche</h2>
              {count ? <span className="nb__pill">{count === 1 ? "1 nuova" : count + " nuove"}</span> : null}
            </div>
            {count ? (
              <button type="button" className="nb__readall" onClick={() => markRead(null)} data-testid={testId + "-mark-all"}>
                <DoneAllRoundedIcon sx={{ fontSize: 18 }} />
                Segna tutte come lette
              </button>
            ) : null}
          </header>

          <div className="nb__tabs" role="tablist" aria-label="Filtra le notifiche">
            <button type="button" role="tab" aria-selected={filter === "all"} className={"nb__tab" + (filter === "all" ? " is-active" : "")} onClick={() => setFilter("all")}>
              Tutte
            </button>
            <button type="button" role="tab" aria-selected={filter === "unread"} className={"nb__tab" + (filter === "unread" ? " is-active" : "")} onClick={() => setFilter("unread")}>
              Non lette{count ? <span className="nb__tabcount">{count}</span> : null}
            </button>
          </div>

          <div className="nb__scroll">
            {groups.length === 0 ? (
              <div className="nb__empty" data-testid={testId + "-empty"}>
                <span className="nb__empty-icon"><DoneAllRoundedIcon sx={{ fontSize: 30 }} /></span>
                <strong>{filter === "unread" ? "Hai letto tutto" : "Nessuna notifica"}</strong>
                <span>Qui trovi gli aggiornamenti del sito e le risposte alle tue richieste.</span>
              </div>
            ) : groups.map((group) => (
              <section key={group.label} className="nb__group">
                <h3 className="nb__group-label">{group.label}</h3>
                <ul className="nb__list">
                  {group.items.map((item) => {
                    const kind = KINDS[item.type] || FALLBACK_KIND;
                    const Icon = kind.Icon;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={"nb-item" + (item.read ? "" : " is-unread")}
                          onClick={() => openItem(item)}
                          data-testid={"notification-" + item.id}
                          data-read={item.read ? "true" : "false"}
                        >
                          <span className={"nb-item__icon is-" + kind.tone} aria-hidden="true"><Icon sx={{ fontSize: 22 }} /></span>
                          <span className="nb-item__body">
                            <span className="nb-item__top">
                              <span className="nb-item__kind">{kind.label}</span>
                              {item.version ? <span className="nb-item__version">v{item.version}</span> : null}
                              {!item.read ? <span className="nb-item__new">Nuova</span> : null}
                            </span>
                            <span className="nb-item__title">{item.title}</span>
                            {item.body ? <span className="nb-item__text">{item.body}</span> : null}
                            <span className="nb-item__time" title={fullDate(item.created_at)}>
                              <ScheduleRoundedIcon sx={{ fontSize: 14 }} />
                              <time dateTime={item.created_at}>{timeAgo(item.created_at, now)}</time>
                            </span>
                          </span>
                          {!item.read ? <span className="nb-item__dot" aria-label="Non letta" /> : <ChevronRightRoundedIcon className="nb-item__chev" sx={{ fontSize: 20 }} />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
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
  return useMemo(() => RELEASES.map((release) => ({
    id: "release-" + release.version,
    type: "version",
    version: release.version,
    link: RELEASE_LINK + ":" + release.version,
    title: "doveguardarlo " + release.version + " · " + release.title,
    body: release.changes.length > 1
      ? release.changes[0].replace(/[.]$/, "") + ", e altre " + (release.changes.length - 1) + " novità."
      : release.changes[0],
    created_at: release.releasedAt,
    read: read.has(release.version),
  })), [read]);
}

export default function NotificationsBell({ notifications }) {
  const navigate = useNavigate();
  const releases = useReleaseItems();
  const base = notifications || { items: [], unread: 0, markRead: () => {} };

  const items = useMemo(
    () => [...releases, ...(base.items || [])].sort((a, b) => toTime(b.created_at) - toTime(a.created_at)),
    [releases, base.items]
  );
  const unread = Number(base.unread || 0) + releases.filter((item) => !item.read).length;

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
