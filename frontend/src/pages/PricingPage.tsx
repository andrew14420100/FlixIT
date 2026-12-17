// @ts-nocheck
/**
 * Pagina Premium (/premium) — edizione Natale, a tutta pagina.
 *
 * Hero immersivo full-bleed con locandine reali del catalogo, neve animata,
 * luci natalizie, marquee di poster, sezioni a tutta larghezza (contenuto
 * interno fino a ~1600px), piattaforme, piani con durate subito sopra le
 * card, confronto, riepilogo con un solo totale, come funziona, FAQ e footer.
 * I prezzi arrivano sempre da /api/public/plans: qui nessuna cifra scritta a
 * mano, solo le caratteristiche fisse di ogni livello (Base fino a 720p,
 * Pro fino a 1080p con download, Unlimited streaming 4K, download fino a 2K e
 * novità subito), uguali per tutte le durate. Sconto Natale solo sul
 * mensile: prezzo barrato e badge arrivano dai campi promo del piano
 * (compare_at_price_cents/promo_label), il totale addebitato è price_cents.
 * Effetti solo CSS/canvas leggero, tutti spenti con prefers-reduced-motion.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import CircularProgress from "@mui/material/CircularProgress";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import MovieFilterOutlinedIcon from "@mui/icons-material/MovieFilterOutlined";
import HdOutlinedIcon from "@mui/icons-material/HdOutlined";
import DevicesOutlinedIcon from "@mui/icons-material/DevicesOutlined";
import BlockOutlinedIcon from "@mui/icons-material/BlockOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import CreditCardOutlinedIcon from "@mui/icons-material/CreditCardOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import CardGiftcardRoundedIcon from "@mui/icons-material/CardGiftcardRounded";
import CurrencyBitcoinRoundedIcon from "@mui/icons-material/CurrencyBitcoinRounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import { useAuthModal } from "src/store/authModal";
import { useCurrentUser, userToken, premiumLabel } from "src/hooks/useCurrentUser";
import { Wordmark } from "src/components/Logo";
import { EARLY_LABEL_AFTER, EARLY_LABEL_UNLIMITED } from "src/utils/premiumAccess";
import "./pricing-page.css";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";

export const euro = (cents) => {
  const value = Number(cents);
  if (!Number.isFinite(value)) return "—";
  return (value / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
};

/* Caratteristiche fisse per livello: non dipendono dalla durata né dai testi
   salvati nei documenti piano, così Base/Pro/Unlimited restano coerenti. */
const PLAN_SPECS = [
  {
    key: "base", name: "Base",
    subtitle: "L'essenziale per guardare tutto il catalogo doveguardarlo.",
    quality: "Fino a 720p", devices: "1 dispositivo",
    ads: "1 pubblicità a contenuto", download: "Senza download",
    early: EARLY_LABEL_AFTER, priority: "Livello 3",
  },
  {
    key: "pro", name: "Pro", featured: true,
    subtitle: "Qualità fino a 1080p, download e nessuna pubblicità.",
    quality: "Fino a 1080p", devices: "2 dispositivi",
    ads: "Senza pubblicità", download: "Download fino a 1080p",
    early: EARLY_LABEL_AFTER, priority: "Livello 2",
  },
  {
    key: "unlimited", name: "Unlimited",
    subtitle: "Streaming 4K, download fino a 2K, dispositivi illimitati e novità subito.",
    quality: "Fino a 4K", devices: "Dispositivi illimitati",
    ads: "Senza pubblicità", download: "Download fino a 2K · 4K UHD MKV con Unlimited Cinema",
    early: EARLY_LABEL_UNLIMITED, priority: "Livello 1",
  },
];

/* Nessuna percentuale di risparmio scritta a mano: la tab la calcola dai
   prezzi reali di /api/public/plans (durationSaveHint), con lo stesso
   arrotondamento delle card, così tab e card non possono divergere se i
   prezzi salvati dall'admin differiscono dal catalogo seed. */
const DURATION_OPTIONS = [
  { key: "month", label: "Mensile", shortLabel: "1 mese", months: 1 },
  { key: "quarter", label: "3 mesi", shortLabel: "3 mesi", months: 3 },
  { key: "half", label: "6 mesi", shortLabel: "6 mesi", months: 6 },
  { key: "year", label: "Annuale", shortLabel: "12 mesi", months: 12 },
];

/* Badge testuali stilizzati (niente loghi scaricati): i marchi restano dei
   rispettivi proprietari e non promettiamo i loro cataloghi integrali. */
const PLATFORMS = [
  { name: "Netflix", className: "is-netflix" },
  { name: "Prime Video", className: "is-prime" },
  { name: "HBO Max", className: "is-hbo" },
  { name: "Disney+", className: "is-disney" },
  { name: "Apple TV+", className: "is-apple" },
  { name: "Paramount+", className: "is-paramount" },
];

function normalizeName(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function planTier(plan) {
  const name = ` ${normalizeName(plan?.name)} `;
  if (name.includes(" unlimited ") || name.includes(" illimitato ")) return "unlimited";
  if (name.includes(" pro ") || name.includes(" standard ")) return "pro";
  if (name.includes(" base ") || name.includes(" basic ")) return "base";
  // Piani storici senza livello nel nome (Mensile/Annuale): valgono come Base.
  if (name.includes(" mensile ") || name.includes(" annuale ")) return "base";
  return null;
}

function durationMatches(plan, durationKey) {
  const days = Number(plan?.duration_days || 0);
  const interval = String(plan?.interval || "").toLowerCase();
  const name = normalizeName(plan?.name);
  if (durationKey === "month") return days === 30 || interval === "month" || name.includes("mensile");
  if (durationKey === "quarter") return days === 90 || name.includes("3 mesi") || name.includes("trimestrale");
  if (durationKey === "half") return days === 180 || name.includes("6 mesi") || name.includes("semestrale");
  if (durationKey === "year") return days === 365 || interval === "year" || name.includes("annuale");
  return false;
}

function attachAdminPlans(plans, durationKey) {
  const source = [...(plans || [])]
    .filter((plan) => plan?.kind !== "addon_unlimited_cinema" && !String(plan?.id||"").startsWith("unlimited-cinema-") && durationMatches(plan, durationKey))
    .sort((a, b) => Number(a?.order || 0) - Number(b?.order || 0));
  return PLAN_SPECS.map((spec) => ({
    ...spec,
    adminPlan: source.find((plan) => planTier(plan) === spec.key) || null,
  }));
}

export function priceBreakdown(plan, duration, monthlyPlan) {
  const totalCents = Math.max(0, Number(plan?.price_cents || 0));
  const months = Math.max(1, Number(duration?.months || 1));
  const effectiveMonthlyCents = totalCents / months;
  const referenceMonthlyCents = Math.max(0, Number(monthlyPlan?.price_cents || 0));
  const fullTotalCents = referenceMonthlyCents > 0 ? referenceMonthlyCents * months : 0;
  const savingsCents = months > 1 && fullTotalCents > totalCents ? fullTotalCents - totalCents : 0;
  const discountPercent = savingsCents > 0 && fullTotalCents > 0
    ? Math.round((savingsCents / fullTotalCents) * 100) : 0;
  return { totalCents, months, effectiveMonthlyCents, referenceMonthlyCents, fullTotalCents, savingsCents, discountPercent, discounted: discountPercent > 0 };
}

/**
 * Testo risparmio della tab durata, calcolato piano per piano dai prezzi
 * reali (totale periodo vs mensile dello stesso livello × mesi), con lo
 * stesso arrotondamento intero mostrato sulle card: se tutti i piani
 * risparmiano uguale mostra quel valore, se differiscono mostra
 * l'intervallo (es. card −20%/−19%/−20% → tab "−19% / −20%"), e senza
 * prezzi caricati o senza risparmio non promette nessuna percentuale.
 */
export function durationSaveHint(plans, duration) {
  if (!duration || Number(duration.months || 1) <= 1) return "nessun vincolo";
  const monthlyByKey = Object.fromEntries(
    attachAdminPlans(plans || [], "month").map((slot) => [slot.key, slot.adminPlan]),
  );
  const percents = attachAdminPlans(plans || [], duration.key)
    .filter((slot) => slot.adminPlan?.id && Number(monthlyByKey[slot.key]?.price_cents || 0) > 0)
    .map((slot) => priceBreakdown(slot.adminPlan, duration, monthlyByKey[slot.key]).discountPercent);
  if (!percents.length) return "pagamento unico";
  const min = Math.min(...percents);
  const max = Math.max(...percents);
  if (max <= 0) return "pagamento unico";
  if (min === max) return `−${min}%`;
  if (min <= 0) return `fino a −${max}%`;
  return `−${min}% / −${max}%`;
}

/**
 * Sconto Natale: solo piano da 1 mese con compare_at_price_cents maggiore
 * del prezzo addebitato (price_cents). Restituisce prezzo barrato ed
 * etichetta badge, oppure null (durate 3/6/12 mesi sempre senza promo).
 */
export function christmasPromo(plan, duration) {
  if (!plan?.id || Number(duration?.months || 1) !== 1) return null;
  const compareAtCents = Number(plan.compare_at_price_cents || 0);
  const priceCents = Number(plan.price_cents || 0);
  if (!(compareAtCents > priceCents && priceCents > 0)) return null;
  return { compareAtCents, label: String(plan.promo_label || "Sconto Natale") };
}

/** "Qualità fino a 4K": abbassa solo la prima lettera, mai la K di 4K. */
export function planQualityLabel(quality) {
  const text = String(quality || "").replace(/4k/gi, "4K");
  return `Qualità ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/** Crypto: Solana USDC anche senza link; legacy solo con HTTPS. */
export function cryptoOption(crypto) {
  if (!crypto?.enabled) return null;
  const solana = crypto.mode === "solana_pay" || (/solana/i.test(crypto.network || "") && String(crypto.currency || "").toUpperCase() === "USDC");
  const url = String(crypto.payment_url || "");
  if (!solana && !url.startsWith("https://")) return null;
  if (solana && !crypto.address) return null;
  return {
    paymentUrl: url, network: String(crypto.network || "Solana"),
    currency: String(crypto.currency || "USDC"), address: String(crypto.address || ""),
    instructions: String(crypto.instructions || ""), mode: solana ? "solana_pay" : "legacy_link",
    cluster: String(crypto.cluster || "devnet"), mint: String(crypto.mint || ""),
    testMode: Boolean(crypto.test_mode), blockedReason: String(crypto.blocked_reason || ""),
    networkFeeNote: String(crypto.network_fee_note || ""),
  };
}

const FAQS = [
  {
    question: "Il piano si rinnova automaticamente?",
    answer: "No. Paghi una sola volta il periodo che scegli (1, 3, 6 o 12 mesi): alla scadenza Premium termina da solo e decidi tu se acquistarlo di nuovo. Nessun addebito a sorpresa, nemmeno dopo le feste.",
  },
  {
    question: "Quando si attiva Premium?",
    answer: "Appena il pagamento viene confermato, Premium si attiva sul tuo account. Se sei già Premium, il nuovo periodo si aggiunge a quello rimasto.",
  },
  {
    question: "Che differenza c'è tra Base, Pro e Unlimited?",
    answer: "Tutti i piani aprono il nostro catalogo vastissimo, con i grandi titoli delle piattaforme più amate. Con lo Sconto Natale il mensile costa Base 3,99 € invece di 4,99 €, Pro 6,49 € invece di 7,99 € e Unlimited 9,99 € invece di 11,99 € (le durate da 3, 6 e 12 mesi restano invariate). Base guarda fino a 720p su 1 dispositivo, con 1 pubblicità a contenuto, senza download e novità dopo 24 ore. Pro sale fino a 1080p su 2 dispositivi, toglie la pubblicità, aggiunge il download fino a 1080p e novità dopo 24 ore. Unlimited arriva fino a 4K in streaming su dispositivi illimitati, senza pubblicità, con download fino a 2K e novità subito. Il download 4K UHD MKV originale è un'opzione separata Unlimited Cinema da 59,99 € in una sola rata annuale (12 mesi, rinnovo manuale), acquistabile solo con Unlimited attivo. Novità subito, prime 24 ore solo per te.",
  },
  {
    question: "La qualità 4K è sempre disponibile?",
    answer: "Con Unlimited guardi fino a 4K quando il titolo lo prevede e la connessione lo permette; Pro arriva fino a 1080p e Base fino a 720p. Se un contenuto è disponibile solo in qualità inferiore, viene riprodotto alla migliore qualità possibile per il tuo piano.",
  },
  {
    question: "Posso cambiare piano o durata?",
    answer: "Sì: acquista il nuovo piano quando vuoi, il periodo si somma a quello rimasto e da subito valgono qualità, dispositivi, pubblicità, download e novità (subito con Unlimited, dopo 24 ore con Base e Pro) del piano più recente.",
  },
  {
    question: "Devo avere un account?",
    answer: "Sì, Premium è legato al tuo profilo doveguardarlo e ti segue su tutti i dispositivi. Se non hai ancora effettuato l'accesso, te lo chiediamo prima del pagamento.",
  },
  {
    question: "Come pago in sicurezza?",
    answer: "Con carta sulle pagine protette di Stripe, con PayPal quando è attivo, oppure in criptovalute quando l'opzione Crypto è attiva in questa pagina (pagamento diretto al link indicato, con rete, valuta e indirizzo mostrati prima di pagare; Premium si attiva dopo la verifica del pagamento). I dati della carta non passano dai nostri server e non vengono salvati da doveguardarlo.",
  },
  {
    question: "Cosa succede alla scadenza?",
    answer: "Torni al piano gratuito: continui a guardare il catalogo fino a 720p con 2 pubblicità a contenuto e novità dopo 24 ore, ma perdi qualità superiore, download, novità subito e gli altri vantaggi Premium. Puoi riattivarlo in qualsiasi momento da questa pagina.",
  },
];

/* ---------- Effetti natalizi ---------- */

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

/** Neve leggera su canvas fisso a tutta pagina; si ferma se la scheda è
 *  nascosta e non parte affatto con prefers-reduced-motion. */
function Snowfall({ reducedMotion }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    if (reducedMotion) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let ctx = null;
    try { ctx = canvas.getContext("2d"); } catch { return undefined; }
    if (!ctx) return undefined;
    let width = 0;
    let height = 0;
    let flakes = [];
    let raf = 0;
    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      const count = Math.min(90, Math.max(32, Math.round(width / 16)));
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 0.7 + Math.random() * 1.8,
        speed: 0.35 + Math.random() * 0.95,
        drift: Math.random() * Math.PI * 2,
        driftSpeed: 0.004 + Math.random() * 0.012,
        alpha: 0.14 + Math.random() * 0.34,
      }));
    };
    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#ffffff";
      for (const flake of flakes) {
        flake.y += flake.speed;
        flake.drift += flake.driftSpeed;
        flake.x += Math.sin(flake.drift) * 0.45;
        if (flake.y > height + 6) { flake.y = -6; flake.x = Math.random() * width; }
        if (flake.x > width + 6) flake.x = -6;
        if (flake.x < -6) flake.x = width + 6;
        ctx.globalAlpha = flake.alpha;
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };
    resize();
    raf = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reducedMotion]);
  if (reducedMotion) return null;
  return <canvas ref={canvasRef} className="pr-snow" aria-hidden="true" />;
}

/** Fila di lucine natalizie lampeggianti (decorativa). */
function Garland({ count = 28 }) {
  return (
    <div className="pr-garland" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={`pr-bulb is-${["red", "gold"][i % 2]}`}
          style={{ animationDelay: `${(i % 7) * 0.22}s` }}
        />
      ))}
    </div>
  );
}

/** Reveal on scroll: aggiunge .is-in agli elementi [data-reveal]. */
function useReveal(rootRef, deps) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return undefined;
    const targets = root.querySelectorAll("[data-reveal]:not(.is-in)");
    if (!targets.length) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/* ---------- Locandine reali del catalogo ---------- */

function tmdbImage(path, size) {
  if (!path) return null;
  const text = String(path);
  if (text.startsWith("http")) return text;
  return `https://image.tmdb.org/t/p/${size}${text.startsWith("/") ? text : `/${text}`}`;
}

function useCatalogArtwork() {
  const [artwork, setArtwork] = useState({ posters: [], backdrop: null });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`${API_URL}/api/public/archive?page=1`, {
          headers: { Accept: "application/json" },
        });
        if (!response.ok) return;
        const data = await response.json();
        const items = Array.isArray(data?.items) ? data.items : [];
        const posters = [...new Set(items
          .map((item) => tmdbImage(item?.poster_path, "w342"))
          .filter(Boolean))]
          .slice(0, 24);
        const backdropItem = items.find((item) => item?.backdrop_path);
        if (!cancelled && posters.length) {
          setArtwork({ posters, backdrop: tmdbImage(backdropItem?.backdrop_path, "w1280") });
        }
      } catch {
        /* Fallback elegante: hero con soli gradienti natalizi. */
      }
    })();
    return () => { cancelled = true; };
  }, []);
  return artwork;
}

function PosterMarquee({ posters, reverse = false }) {
  if (!posters.length) return null;
  const row = [...posters, ...posters];
  return (
    <div className={`pr-marquee${reverse ? " is-reverse" : ""}`} aria-hidden="true">
      <div className="pr-marquee__track">
        {row.map((src, i) => (
          <img key={`${src}-${i}`} src={src} alt="" loading="lazy" decoding="async" />
        ))}
      </div>
    </div>
  );
}

/* ---------- Card piano ----------
   NIENTE data-reveal sulle card piano: il reveal aggiunge .is-in via
   IntersectionObserver fuori da React; alla selezione la className
   cambia (is-active) e React riscrive l'attributo class cancellando
   is-in -> opacity:0 e la card appena selezionata e quella prima
   selezionata sparivano. Le card devono essere sempre visibili. */

function PlanCard({ slot, duration, monthlyPlan, active, onSelect }) {
  const plan = slot.adminPlan;
  const available = Boolean(plan?.id);
  const pricing = priceBreakdown(plan, duration, monthlyPlan);
  const promo = available ? christmasPromo(plan, duration) : null;
  return (
    <article
      className={`pr-card${slot.featured ? " is-featured" : ""}${active ? " is-active" : ""}${available ? "" : " is-unavailable"}`}
      data-testid={`premium-plan-${slot.key}`}
    >
      {active ? <span className="pr-card__badge pr-card__badge--selected"><CheckRoundedIcon aria-hidden="true" /> Selezionato</span>
        : slot.featured ? <span className="pr-card__badge">Più scelto</span> : null}
      <h3 className="pr-card__name">{slot.name}</h3>
      <p className="pr-card__subtitle">{slot.subtitle}</p>

      <div className="pr-card__price">
        {available ? (
          <>
            <span className="pr-card__amount" data-testid={`premium-price-${slot.key}`}>{euro(pricing.effectiveMonthlyCents)}</span>
            <span className="pr-card__per">/ mese</span>
          </>
        ) : (
          <span className="pr-card__amount" data-testid={`premium-price-${slot.key}`}>—</span>
        )}
      </div>
      {promo ? (
        <p className="pr-card__promo" data-testid={`premium-promo-${slot.key}`}>
          <s>{euro(promo.compareAtCents)}</s>
          <span className="pr-card__promo-badge">{promo.label}</span>
        </p>
      ) : null}
      <p className="pr-card__total">
        {available
          ? (duration.months > 1
            ? <>Totale per {duration.shortLabel}: <strong>{euro(pricing.totalCents)}</strong>
                {pricing.discounted ? <> · risparmi {euro(pricing.savingsCents)} (−{pricing.discountPercent}%)</> : null}</>
            : <>Un solo pagamento, nessun rinnovo automatico.</>)
          : "Non disponibile per questa durata."}
      </p>

      <ul className="pr-card__features">
        <li><CheckRoundedIcon aria-hidden="true" /> Catalogo vastissimo, sempre in crescita</li>
        <li><CheckRoundedIcon aria-hidden="true" /> {planQualityLabel(slot.quality)}</li>
        <li><CheckRoundedIcon aria-hidden="true" /> {slot.devices}</li>
        <li><CheckRoundedIcon aria-hidden="true" /> {slot.ads}</li>
        <li><CheckRoundedIcon aria-hidden="true" /> {slot.download}</li>
        <li><CheckRoundedIcon aria-hidden="true" /> {slot.early}</li>
      </ul>

      <button
        type="button"
        className={`pr-card__cta${active ? " is-active" : ""}`}
        disabled={!available}
        aria-pressed={available ? active : undefined}
        data-testid={`premium-select-${slot.key}`}
        onClick={() => available && onSelect(slot.key)}
      >
        {available ? (active ? "Piano selezionato" : `Scegli ${slot.name}`) : "Non disponibile"}
      </button>
    </article>
  );
}

export function Component() {
  const { user } = useCurrentUser();
  const openAuthModal = useAuthModal((s) => s.openModal);
  const [plans, setPlans] = useState(null);
  const [plansError, setPlansError] = useState(null);
  const [paypalEnabled, setPaypalEnabled] = useState(false);
  const [crypto, setCrypto] = useState(null);
  const [cryptoOpen, setCryptoOpen] = useState(false);
  const [cryptoResult, setCryptoResult] = useState(null);
  const [cryptoError, setCryptoError] = useState(null);
  const [addressCopied, setAddressCopied] = useState(false);
  const [amountCopied, setAmountCopied] = useState(false);
  const [cryptoChecking, setCryptoChecking] = useState(false);
  const [durationKey, setDurationKey] = useState("month");
  const [selectedKey, setSelectedKey] = useState("pro");
  const [addonSelected, setAddonSelected] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const plansRef = useRef(null);
  const rootRef = useRef(null);
  const reducedMotion = usePrefersReducedMotion();
  const artwork = useCatalogArtwork();

  const loadPlans = useCallback(async () => {
    setPlans(null);
    setPlansError(null);
    try {
      const response = await fetch(`${API_URL}/api/public/plans`, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("plans_unavailable");
      const data = await response.json();
      setPlans(Array.isArray(data?.items) ? data.items : []);
      setPaypalEnabled(Boolean(data?.paypal_enabled));
      setCrypto(cryptoOption(data?.crypto));
    } catch {
      setPlans([]);
      setPlansError("Non riusciamo a caricare i piani in questo momento. Controlla la connessione e riprova.");
    }
  }, []);

  useEffect(() => { loadPlans(); }, [loadPlans]);

  const duration = DURATION_OPTIONS.find((item) => item.key === durationKey) || DURATION_OPTIONS[0];
  const slots = useMemo(() => attachAdminPlans(plans || [], durationKey), [plans, durationKey]);
  const monthlySlots = useMemo(() => attachAdminPlans(plans || [], "month"), [plans]);
  const monthlyPlanByKey = useMemo(
    () => Object.fromEntries(monthlySlots.map((slot) => [slot.key, slot.adminPlan])),
    [monthlySlots],
  );
  const durationHints = useMemo(
    () => Object.fromEntries(DURATION_OPTIONS.map((item) => [item.key, durationSaveHint(plans || [], item)])),
    [plans],
  );
  const selectedSlot = slots.find((slot) => slot.key === selectedKey) || slots[0] || null;
  // Unlimited Cinema: una sola rata annuale, indipendente dalla durata Premium scelta.
  const addonPlan = (plans || []).find((plan) => (plan?.kind === "addon_unlimited_cinema" || String(plan?.id || "").startsWith("unlimited-cinema-")) && durationMatches(plan, "year")) || null;
  const addonDuration = DURATION_OPTIONS.find((item) => item.key === "year");
  const isAdmin = user?.role === "admin" || user?.role === "superadmin";
  const hasUnlimited = Boolean(user?.entitlements?.tier === "unlimited" || (/unlimited/i.test(user?.premium?.plan_name || "") && user?.premium?.active));
  const addonActive = Boolean(user?.unlimited_cinema?.active || user?.entitlements?.unlimited_cinema?.active);
  const selectedPlan = addonSelected ? addonPlan : selectedSlot?.adminPlan || null;
  const selectedPricing = priceBreakdown(
    selectedPlan, addonSelected ? addonDuration : duration,
    addonSelected ? null : selectedSlot ? monthlyPlanByKey[selectedSlot.key] : null,
  );
  const hasAvailablePlan = slots.some((slot) => slot.adminPlan?.id);
  const selectedPromo = christmasPromo(selectedPlan, duration);

  useEffect(() => {
    if (plans === null || selectedPlan?.id) return;
    const first = slots.find((slot) => slot.adminPlan?.id);
    if (first) setSelectedKey(first.key);
  }, [plans, slots, selectedPlan?.id]);

  useReveal(rootRef, [plans, durationKey, artwork.posters.length]);

  const selectDuration = (key) => { setDurationKey(key); setError(null); };
  const selectPlan = (key) => { setSelectedKey(key); setAddonSelected(false); setError(null); };
  // Cambiando piano/durata il riferimento crypto precedente non vale più.
  useEffect(() => { setCryptoResult(null); setCryptoError(null); setAddressCopied(false); setAmountCopied(false); },
    [selectedKey, durationKey, addonSelected]);

  const startCrypto = async () => {
    if (!crypto || !selectedPlan?.id) return;
    if (!userToken()) { openAuthModal("login"); return; }
    setBusy("crypto"); setCryptoError(null);
    try {
      const response = await fetch(`${API_URL}/api/payments/crypto/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken()}` },
        body: JSON.stringify({ plan_id: selectedPlan.id, idempotency_key: `${selectedPlan.id}-${Date.now()}` }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Pagamento crypto non avviato");
      setCryptoResult(data);
    } catch (e) { setCryptoError(e?.message || "Pagamento crypto non avviato"); }
    finally { setBusy(null); }
  };

  const copyAddress = async () => {
    try { await navigator.clipboard.writeText(crypto?.address || ""); setAddressCopied(true); }
    catch { setAddressCopied(false); }
  };
  const copyAmount = async () => {
    try { await navigator.clipboard.writeText(cryptoResult?.amount_usdc || ""); setAmountCopied(true); }
    catch { setAmountCopied(false); }
  };
  const verifyCrypto = async () => {
    if (!cryptoResult?.transaction_id || cryptoChecking) return;
    setCryptoChecking(true); setCryptoError(null);
    try {
      const response = await fetch(`${API_URL}/api/payments/crypto/${cryptoResult.transaction_id}/verify`, {
        method: "POST", headers: { Authorization: `Bearer ${userToken()}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Verifica non riuscita");
      setCryptoResult(data);
    } catch (e) { setCryptoError(e?.message || "Verifica non riuscita"); }
    finally { setCryptoChecking(false); }
  };
  useEffect(() => {
    if (!cryptoResult?.transaction_id || cryptoResult.mode !== "solana_pay" || cryptoResult.status !== "pending") return undefined;
    const timer = setInterval(verifyCrypto, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cryptoResult?.transaction_id, cryptoResult?.status]);
  const scrollToPlans = () => plansRef.current?.scrollIntoView?.({
    behavior: reducedMotion ? "auto" : "smooth", block: "start",
  });

  const pay = async (provider) => {
    if (!selectedPlan?.id) return;
    if (!userToken()) { openAuthModal("login"); return; }
    setBusy(provider); setError(null);
    try {
      const path = provider === "stripe" ? "/api/payments/stripe/checkout" : "/api/payments/paypal/create-order";
      const response = await fetch(`${API_URL}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken()}` },
        body: JSON.stringify({ plan_id: selectedPlan.id, origin_url: window.location.origin }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Pagamento non avviato");
      const url = provider === "stripe" ? data.checkout_url : data.approve_url;
      if (!url) throw new Error("URL di pagamento mancante");
      window.location.href = url;
    } catch (e) { setError(e?.message || "Pagamento non avviato"); setBusy(null); }
  };

  const half = Math.ceil(artwork.posters.length / 2);
  const marqueeA = artwork.posters.slice(0, half);
  const marqueeB = artwork.posters.slice(half);

  return (
    <main className="pr" data-testid="pricing-page" ref={rootRef}>
      <Snowfall reducedMotion={reducedMotion} />

      {/* ---------- Hero immersivo a tutto schermo ---------- */}
      <section className="pr-hero">
        {artwork.backdrop ? (
          <img className="pr-hero__backdrop" src={artwork.backdrop} alt="" aria-hidden="true" decoding="async" />
        ) : null}
        <div className="pr-hero__veil" aria-hidden="true" />
        <Garland />
        <div className="pr-inner pr-hero__content">
          <p className="pr-hero__badge">
            <CardGiftcardRoundedIcon aria-hidden="true" /> Offerta di Natale
          </p>
          <p className="pr-hero__eyebrow">
            <WorkspacePremiumRoundedIcon aria-hidden="true" /> doveguardarlo Premium
          </p>
          <h1 className="pr-hero__title">
            Questo Natale,<br />
            <span className="pr-hero__title-gold">il cinema è in 4K.</span>
          </h1>
          <p className="pr-hero__text">
            Fatti un regalo: i grandi titoli di <strong>Netflix, Prime Video, HBO Max</strong> e
            delle altre piattaforme più amate, in un unico catalogo <strong>vastissimo e in
            continua crescita</strong>, con qualità <strong>fino a 4K</strong>, download fino a 2K,
            dispositivi illimitati e, con Unlimited, <strong>novità subito, prime 24 ore solo per te</strong>{" "}
            (con Base e Pro novità dopo 24 ore). Sconto Natale sul mensile: paghi solo il periodo
            che scegli, <strong>nessun rinnovo automatico</strong>.
          </p>
          <div className="pr-hero__actions">
            <button type="button" className="pr-btn pr-btn--primary pr-btn--shimmer" onClick={scrollToPlans}>
              Scopri i piani di Natale
            </button>
            <span className="pr-hero__note">Attivazione immediata · Carta{paypalEnabled ? ", PayPal" : ""}{crypto ? " e Crypto" : ""}</span>
          </div>
          {user?.is_premium ? (
            <p className="pr-hero__status" role="status"><CheckRoundedIcon aria-hidden="true" /> {premiumLabel(user)}</p>
          ) : null}
        </div>
        <div className="pr-hero__marquees">
          <PosterMarquee posters={marqueeA} />
          <PosterMarquee posters={marqueeB} />
        </div>
      </section>

      {/* ---------- Piattaforme ---------- */}
      <section className="pr-band pr-band--alt" aria-labelledby="pr-platforms-title">
        <div className="pr-inner" data-reveal>
          <h2 id="pr-platforms-title" className="pr-section-title pr-section-title--center">
            Tutte le piattaforme che ami, un unico catalogo
          </h2>
          <p className="pr-section-sub pr-section-sub--center">
            I grandi titoli delle piattaforme più amate, raccolti nel nostro catalogo
            vastissimo e in continua crescita: film e serie TV da guardare in qualità
            fino a 4K, senza saltare da un abbonamento all'altro.
          </p>
          <ul className="pr-platforms">
            {PLATFORMS.map((platform) => (
              <li key={platform.name} className={`pr-platform ${platform.className}`}>
                {platform.name}
              </li>
            ))}
          </ul>
          <div className="pr-perks pr-perks--center">
            <span><HdOutlinedIcon aria-hidden="true" /> 720p Base · 1080p Pro · 4K Unlimited</span>
            <span><DevicesOutlinedIcon aria-hidden="true" /> Fino a dispositivi illimitati</span>
            <span><BlockOutlinedIcon aria-hidden="true" /> Senza pubblicità e con download da Pro</span>
            <span><CalendarMonthOutlinedIcon aria-hidden="true" /> 1, 3, 6 o 12 mesi, senza rinnovo automatico</span>
          </div>
          <p className="pr-platforms__note">
            I marchi citati appartengono ai rispettivi proprietari; la disponibilità
            dei singoli titoli può variare nel tempo.
          </p>
        </div>
      </section>

      {/* ---------- Piani ---------- */}
      <section className="pr-band pr-band--red" ref={plansRef} aria-labelledby="pr-plans-title">
        <div className="pr-inner">
          <div data-reveal>
            <h2 id="pr-plans-title" className="pr-section-title pr-section-title--center">
              Scegli piano e durata
            </h2>
            <p className="pr-section-sub pr-section-sub--center">
              Il prezzo grande è il costo al mese; sotto trovi il totale del periodo.
              Più lungo è il periodo, più risparmi rispetto al mensile: il regalo
              perfetto da farsi sotto l'albero.
            </p>
          </div>

          <div className="pr-durations" role="tablist" aria-label="Durata abbonamento Premium">
            {DURATION_OPTIONS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={durationKey === item.key}
                className={`pr-duration${durationKey === item.key ? " is-active" : ""}`}
                data-testid={`premium-duration-${item.key}`}
                onClick={() => selectDuration(item.key)}
              >
                <span>{item.label}</span>
                <small>{durationHints[item.key]}</small>
              </button>
            ))}
          </div>

          {plans === null ? (
            <div className="pr-skeleton" role="status" aria-label="Caricamento dei piani Premium">
              {[0, 1, 2].map((i) => <div key={i} className="pr-skeleton__card" aria-hidden="true" />)}
            </div>
          ) : plansError ? (
            <div className="pr-state" role="alert" data-testid="premium-plans-error">
              <WorkspacePremiumRoundedIcon aria-hidden="true" />
              <h3>I piani non sono stati caricati</h3>
              <p>{plansError}</p>
              <button type="button" className="pr-btn pr-btn--primary" onClick={loadPlans}>Riprova</button>
            </div>
          ) : (
            <>
              {!hasAvailablePlan ? (
                <p className="pr-unavailable" role="status" data-testid="premium-plans-unavailable">
                  I piani per la durata <strong>{duration.label.toLowerCase()}</strong> non sono
                  disponibili in questo momento. Prova un'altra durata oppure torna tra poco.
                </p>
              ) : null}
              <div className="pr-grid">
                {slots.map((slot) => (
                  <PlanCard
                    key={`${durationKey}-${slot.key}`}
                    slot={slot}
                    duration={duration}
                    monthlyPlan={monthlyPlanByKey[slot.key]}
                    active={!addonSelected && selectedKey === slot.key}
                    onSelect={selectPlan}
                  />
                ))}
              </div>
            </>
          )}

          {addonPlan ? <section className={`pr-addon${addonSelected ? " is-active" : ""}`} data-testid="premium-addon-cinema" aria-labelledby="pr-addon-title">
            <div><p className="pr-checkout__eyebrow">Opzione aggiuntiva</p><h3 id="pr-addon-title">Unlimited Cinema · Annuale</h3>
            <p>Download <strong>4K UHD MKV originale</strong> per qualità video e audio surround migliori, quando il file MKV è disponibile. Unlimited da solo include download 720p, 1080p e 2K.</p>
            <p>{isAdmin ? "Già inclusa per admin e amministratore completo." : addonActive ? `Attiva${user?.unlimited_cinema?.expiresAt ? ` fino al ${new Date(user.unlimited_cinema.expiresAt).toLocaleDateString("it-IT")}` : ""}: puoi rinnovarla manualmente per altri 12 mesi, il periodo si somma.` : hasUnlimited ? "Hai Unlimited attivo: puoi aggiungerla ora." : "Acquistabile solo dopo aver attivato Unlimited."} Una sola rata annuale, nessun rinnovo automatico.</p></div>
            <div className="pr-addon__buy"><strong>{euro(addonPlan.price_cents)}</strong><span>una rata · 12 mesi</span>
            <button type="button" className="pr-card__cta" disabled={!hasUnlimited || isAdmin} aria-pressed={addonSelected} data-testid="premium-select-addon-cinema" onClick={() => { setAddonSelected(true); setError(null); }}>{isAdmin ? "Già inclusa" : hasUnlimited ? (addonSelected ? "Opzione selezionata" : "Aggiungi Unlimited Cinema") : "Serve Unlimited attivo"}</button></div>
          </section> : null}
          <section className="pr-checkout" aria-labelledby="pr-checkout-title" data-reveal>
            <div className="pr-checkout__info">
              <p className="pr-checkout__eyebrow">Riepilogo</p>
              <h3 id="pr-checkout-title">
                {addonSelected ? "Unlimited Cinema · Annuale" : selectedSlot ? `${selectedSlot.name} · ${duration.label}` : "Seleziona un piano"}
              </h3>
              {selectedPlan?.id ? (
                <p className="pr-checkout__total">
                  Totale da pagare ora: <strong>{euro(selectedPricing.totalCents)}</strong>
                  {selectedPromo ? (
                    <> <s>{euro(selectedPromo.compareAtCents)}</s>{" "}
                      <span className="pr-checkout__promo-badge">{selectedPromo.label}</span></>
                  ) : null}
                  {addonSelected
                    ? <> per 12 mesi, rinnovo manuale annuale</>
                    : duration.months > 1
                      ? <> per {duration.shortLabel} ({euro(selectedPricing.effectiveMonthlyCents)}/mese
                          {selectedPricing.discounted ? <>, risparmi {euro(selectedPricing.savingsCents)}</> : null})</>
                      : null}
                </p>
              ) : (
                <p className="pr-checkout__total">Questa combinazione non è disponibile: scegli un'altra durata o riprova più tardi.</p>
              )}
              <ul className="pr-checkout__notes">
                <li><CheckRoundedIcon aria-hidden="true" /> Attivazione immediata dopo la conferma del pagamento</li>
                <li><CheckRoundedIcon aria-hidden="true" /> Nessun rinnovo automatico alla scadenza</li>
                <li><LockOutlinedIcon aria-hidden="true" /> Pagamento sulle pagine protette di Stripe{paypalEnabled ? " o PayPal" : ""}{crypto ? ", oppure Crypto diretto" : ""}</li>
              </ul>
              {!userToken() ? <p className="pr-checkout__login">Prima del pagamento ti verrà chiesto di accedere o registrarti.</p> : null}
              {error ? <p className="pr-checkout__error" role="alert">{error}</p> : null}
            </div>
            <div className="pr-checkout__actions">
              <button
                type="button"
                className="pr-btn pr-btn--pay pr-btn--shimmer"
                disabled={!selectedPlan?.id || Boolean(busy)}
                onClick={() => pay("stripe")}
              >
                {busy === "stripe"
                  ? <CircularProgress size={20} sx={{ color: "#111" }} />
                  : <><CreditCardOutlinedIcon aria-hidden="true" /> Paga {selectedPlan?.id ? euro(selectedPricing.totalCents) : ""} con carta</>}
              </button>
              {paypalEnabled ? (
                <button
                  type="button"
                  className="pr-btn pr-btn--glass"
                  disabled={!selectedPlan?.id || Boolean(busy)}
                  onClick={() => pay("paypal")}
                >
                  {busy === "paypal"
                    ? <CircularProgress size={20} sx={{ color: "#fff" }} />
                    : <>Paga {selectedPlan?.id ? euro(selectedPricing.totalCents) : ""} con PayPal</>}
                </button>
              ) : null}
              {crypto ? (
                <button
                  type="button"
                  className="pr-btn pr-btn--glass pr-btn--crypto"
                  disabled={!selectedPlan?.id || Boolean(busy)}
                  aria-expanded={cryptoOpen}
                  data-testid="premium-crypto-toggle"
                  onClick={() => setCryptoOpen((v) => !v)}
                >
                  <CurrencyBitcoinRoundedIcon aria-hidden="true" /> Paga {selectedPlan?.id ? euro(selectedPricing.totalCents) : ""} con Crypto
                </button>
              ) : null}
              {crypto && cryptoOpen ? (
                <div className="pr-crypto" data-testid="premium-crypto-panel">
                  <p className="pr-crypto__amount">
                    <strong>{addonSelected ? "Unlimited Cinema · Annuale" : `${selectedSlot?.name} · ${duration.label}`}</strong>: {euro(selectedPricing.totalCents)}
                    {crypto.currency ? <> in <strong>{crypto.currency}</strong></> : null}
                    {crypto.network ? <> su rete <strong>{crypto.network}</strong></> : null}
                  </p>
                  <p className="pr-crypto__warn">
                    Invia solo {crypto.currency} su {crypto.network} ({crypto.cluster === "devnet" ? "Devnet, collaudo senza denaro reale" : "Mainnet"}):
                    una rete o valuta diversa può far perdere i fondi. Premium si attiva solo dopo verifica on-chain finalizzata;
                    screenshot e dichiarazioni non sono prove. {crypto.networkFeeNote}
                  </p>
                  {crypto.address ? (
                    <div className="pr-crypto__address">
                      <span>Indirizzo pubblico</span>
                      <code data-testid="premium-crypto-address">{crypto.address}</code>
                      <button type="button" className="pr-crypto__copy" onClick={copyAddress} data-testid="premium-crypto-copy">
                        <ContentCopyRoundedIcon aria-hidden="true" /> {addressCopied ? "Copiato" : "Copia"}
                      </button>
                    </div>
                  ) : null}
                  {crypto.instructions ? <p className="pr-crypto__instructions">{crypto.instructions}</p> : null}
                  {cryptoError ? <p className="pr-checkout__error" role="alert">{cryptoError}</p> : null}
                  {crypto.blockedReason ? <p className="pr-checkout__error" role="alert">{crypto.blockedReason}</p> : null}
                  {cryptoResult ? (
                    <>
                      <p className="pr-crypto__reference" role="status" data-testid="premium-crypto-reference">
                        Riferimento univoco: <strong>{cryptoResult.reference}</strong>
                        {cryptoResult.amount_usdc ? <> · Importo esatto <strong>{cryptoResult.amount_usdc} USDC</strong> per {euro(cryptoResult.amount_cents)}</> : null}
                        {cryptoResult.expires_at ? <> · Quotazione valida fino alle {new Date(cryptoResult.expires_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</> : null}
                      </p>
                      {cryptoResult.quote?.eur_usdc ? <p className="pr-crypto__instructions">Cambio EUR/USDC {cryptoResult.quote.eur_usdc} · {cryptoResult.quote.source}{cryptoResult.quote.fx_date ? ` · fixing ${cryptoResult.quote.fx_date}` : ""}. Euro e dollari non sono equiparati.</p> : null}
                      {cryptoResult.qr_svg ? <img className="pr-crypto__qr" src={cryptoResult.qr_svg} alt="QR Solana Pay per pagare con Phantom" data-testid="premium-crypto-qr" /> : null}
                      {cryptoResult.amount_usdc ? <button type="button" className="pr-crypto__copy" onClick={copyAmount} data-testid="premium-crypto-copy-amount"><ContentCopyRoundedIcon aria-hidden="true" /> {amountCopied ? "Importo copiato" : `Copia importo ${cryptoResult.amount_usdc} USDC`}</button> : null}
                      {cryptoResult.phantom_url ? <a className="pr-btn pr-btn--pay pr-crypto__pay" href={cryptoResult.phantom_url} data-testid="premium-crypto-phantom">Paga con Phantom</a> : null}
                      {cryptoResult.solana_pay_url ? <a className="pr-crypto__solana-link" href={cryptoResult.solana_pay_url} data-testid="premium-crypto-solana-pay">Apri richiesta Solana Pay</a> : null}
                      {(cryptoResult.payment_url || crypto.paymentUrl) ? <a className="pr-crypto__solana-link" href={cryptoResult.payment_url || crypto.paymentUrl} target="_blank" rel="noopener noreferrer" data-testid="premium-crypto-pay-link">Link di pagamento alternativo</a> : null}
                      {cryptoResult.mode === "solana_pay" ? <button type="button" className="pr-btn pr-btn--glass pr-crypto__pay" disabled={cryptoChecking || ["paid","paid_test"].includes(cryptoResult.status)} onClick={verifyCrypto} data-testid="premium-crypto-verify">{cryptoChecking ? "Verifica on-chain…" : cryptoResult.status === "paid" ? "Pagamento verificato: Premium attivo" : cryptoResult.status === "paid_test" ? "Devnet verificata: collaudo completato" : "Ho pagato: verifica ora"}</button> : null}
                      {cryptoResult.verification_reason ? <p className="pr-crypto__instructions" role="status">{cryptoResult.verification_reason}</p> : null}
                    </>
                  ) : (
                    <button type="button" className="pr-btn pr-btn--pay pr-crypto__pay" disabled={!selectedPlan?.id || Boolean(busy) || Boolean(crypto.blockedReason)} onClick={startCrypto} data-testid="premium-crypto-start">
                      {busy === "crypto" ? <CircularProgress size={20} sx={{ color: "#111" }} /> : <><CurrencyBitcoinRoundedIcon aria-hidden="true" /> {crypto.mode === "solana_pay" ? "Genera QR Phantom / Solana Pay" : "Continua con Crypto"}</>}
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          </section>
        </div>
      </section>

      {/* ---------- Confronto ---------- */}
      <section className="pr-band" aria-labelledby="pr-compare-title">
        <div className="pr-inner" data-reveal>
          <h2 id="pr-compare-title" className="pr-section-title pr-section-title--center">Confronta i piani</h2>
          <div className="pr-table-wrap">
            <table className="pr-table">
              <thead>
                <tr>
                  <th scope="col"><span className="pr-visually-hidden">Caratteristica</span></th>
                  {PLAN_SPECS.map((spec) => (
                    <th key={spec.key} scope="col" className={spec.featured ? "is-featured" : undefined}>
                      {spec.name}{spec.featured ? <small>Più scelto</small> : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr><th scope="row">Catalogo vastissimo Film e Serie TV</th><td>Sì</td><td>Sì</td><td>Sì</td></tr>
                <tr><th scope="row">Grandi titoli Netflix, Prime Video, HBO Max e altre piattaforme</th><td>Sì</td><td>Sì</td><td>Sì</td></tr>
                <tr><th scope="row">Qualità video</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.quality}</td>)}</tr>
                <tr><th scope="row">Dispositivi</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.devices}</td>)}</tr>
                <tr><th scope="row">Pubblicità</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.ads}</td>)}</tr>
                <tr><th scope="row">Download</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.download}</td>)}</tr>
                <tr><th scope="row">Nuovi contenuti</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.early}</td>)}</tr>
                <tr><th scope="row">Priorità</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.priority}</td>)}</tr>
                <tr><th scope="row">Rinnovo automatico</th><td>No</td><td>No</td><td>No</td></tr>
              </tbody>
            </table>
          </div>
          <p className="pr-compare__note">Priorità: il livello 1 è il più alto. La qualità effettiva dipende anche dal titolo e dalla connessione; le novità sono subito, prime 24 ore solo per Unlimited, mentre con Base, Pro e il piano gratuito arrivano dopo 24 ore.</p>
        </div>
      </section>

      {/* ---------- Catalogo / come funziona ---------- */}
      <section className="pr-band pr-band--alt" aria-labelledby="pr-catalog-title">
        <div className="pr-inner">
          <div data-reveal>
            <h2 id="pr-catalog-title" className="pr-section-title pr-section-title--center">
              Un catalogo vastissimo, per tutte le feste
            </h2>
            <p className="pr-section-sub pr-section-sub--center">
              Film di Natale, grandi classici, serie da maratona e le uscite del momento:
              il catalogo doveguardarlo cresce in continuazione, così durante le feste
              trovi sempre qualcosa di nuovo da guardare, fino a 4K.
            </p>
          </div>
          <div className="pr-catalog-marquee" data-reveal>
            <PosterMarquee posters={artwork.posters} />
          </div>
          <p className="pr-catalog-cta" data-reveal>
            <Link className="pr-btn pr-btn--glass" to="/archivio">
              <MovieFilterOutlinedIcon aria-hidden="true" /> Esplora il catalogo
            </Link>
          </p>

          <h2 id="pr-how-title" className="pr-section-title pr-section-title--center pr-how-title">Come funziona</h2>
          <ol className="pr-how__steps">
            <li data-reveal><strong>1 · Scegli</strong><span>Piano e durata: il totale è sempre chiaro prima di pagare.</span></li>
            <li data-reveal><strong>2 · Accedi</strong><span>Premium si lega al tuo account doveguardarlo.</span></li>
            <li data-reveal><strong>3 · Paga</strong><span>Carta con Stripe{paypalEnabled ? " o PayPal" : ""}, sulle pagine protette del fornitore.</span></li>
            <li data-reveal><strong>4 · Guarda</strong><span>Attivazione immediata, fino alla scadenza scelta. Buone feste!</span></li>
          </ol>
        </div>
      </section>

      {/* ---------- FAQ ---------- */}
      <section className="pr-band pr-band--red" aria-labelledby="pr-faq-title">
        <div className="pr-inner pr-inner--narrow" data-reveal>
          <h2 id="pr-faq-title" className="pr-section-title pr-section-title--center">Domande frequenti</h2>
          <div className="pr-faq__list">
            {FAQS.map((faq) => (
              <details key={faq.question} className="pr-faq__item">
                <summary>{faq.question}</summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <footer className="pr-footer">
        <Garland count={36} />
        <div className="pr-inner">
          <Link to="/" className="pr-footer__logo" aria-label="doveguardarlo – Home">
            <Wordmark height={36} testId="premium-footer-logo" />
          </Link>
          <p className="pr-footer__tagline">Film e serie TV in streaming in Italia: scopri subito su quale piattaforma guardarli, anche in 4K.</p>
          <p className="pr-footer__premium">doveguardarlo Premium · Pagamento una tantum, nessun rinnovo automatico. Buon Natale!</p>
          <nav aria-label="Collegamenti utili">
            <Link to="/">Home</Link>
            <Link to="/archivio">Catalogo</Link>
            <Link to="/piattaforme">Piattaforme</Link>
            <Link to="/termini">Termini</Link>
            <Link to="/privacy">Privacy e cookie</Link>
          </nav>
          <p className="pr-footer__copy">doveguardarlo © {new Date().getFullYear()}</p>
        </div>
      </footer>
    </main>
  );
}

export default Component;
