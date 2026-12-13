// @ts-nocheck
/**
 * Pagina Premium (/premium) — rifatta da zero.
 *
 * Struttura: hero compatto, scelta durata subito sopra le card dei piani,
 * confronto in tabella, riepilogo con un solo totale, sezioni esclusive,
 * come funziona, FAQ e footer. I prezzi arrivano sempre da /api/public/plans
 * (documenti premium_plans, seedati dal backend): qui non c'è nessun prezzo
 * scritto a mano, solo le caratteristiche fisse di ogni livello, uguali per
 * tutte le durate.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import CircularProgress from "@mui/material/CircularProgress";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import MovieFilterOutlinedIcon from "@mui/icons-material/MovieFilterOutlined";
import LocalMoviesOutlinedIcon from "@mui/icons-material/LocalMoviesOutlined";
import MovieCreationOutlinedIcon from "@mui/icons-material/MovieCreationOutlined";
import HdOutlinedIcon from "@mui/icons-material/HdOutlined";
import DevicesOutlinedIcon from "@mui/icons-material/DevicesOutlined";
import BlockOutlinedIcon from "@mui/icons-material/BlockOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import CreditCardOutlinedIcon from "@mui/icons-material/CreditCardOutlined";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import { useAuthModal } from "src/store/authModal";
import { useCurrentUser, userToken, premiumLabel } from "src/hooks/useCurrentUser";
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
    ads: "1 pubblicità a contenuto", priority: "Livello 3",
  },
  {
    key: "pro", name: "Pro", featured: true,
    subtitle: "Più qualità e nessuna interruzione pubblicitaria.",
    quality: "Fino a 1080p", devices: "2 dispositivi",
    ads: "Senza pubblicità", priority: "Livello 2",
  },
  {
    key: "unlimited", name: "Unlimited",
    subtitle: "La massima libertà di visione su tutti i tuoi dispositivi.",
    quality: "Fino a 1080p", devices: "Dispositivi illimitati",
    ads: "Senza pubblicità", priority: "Livello 1",
  },
];

const DURATION_OPTIONS = [
  { key: "month", label: "Mensile", shortLabel: "1 mese", months: 1 },
  { key: "quarter", label: "3 mesi", shortLabel: "3 mesi", months: 3, saveHint: "circa −15%" },
  { key: "half", label: "6 mesi", shortLabel: "6 mesi", months: 6, saveHint: "circa −33%" },
  { key: "year", label: "Annuale", shortLabel: "12 mesi", months: 12, saveHint: "circa −33%" },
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
    .filter((plan) => durationMatches(plan, durationKey))
    .sort((a, b) => Number(a?.order || 0) - Number(b?.order || 0));
  return PLAN_SPECS.map((spec) => ({
    ...spec,
    adminPlan: source.find((plan) => planTier(plan) === spec.key) || null,
  }));
}

function priceBreakdown(plan, duration, monthlyPlan) {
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

const FAQS = [
  {
    question: "Il piano si rinnova automaticamente?",
    answer: "No. Paghi una sola volta il periodo che scegli (1, 3, 6 o 12 mesi): alla scadenza Premium termina da solo e decidi tu se acquistarlo di nuovo. Nessun addebito a sorpresa.",
  },
  {
    question: "Quando si attiva Premium?",
    answer: "Appena il pagamento viene confermato, Premium si attiva sul tuo account. Se sei già Premium, il nuovo periodo si aggiunge a quello rimasto.",
  },
  {
    question: "Che differenza c'è tra Base, Pro e Unlimited?",
    answer: "Base guarda tutto il catalogo fino a 720p su 1 dispositivo, con 1 pubblicità a contenuto. Pro sale a 1080p su 2 dispositivi e toglie la pubblicità. Unlimited è come Pro, ma senza limite di dispositivi. Le sezioni esclusive Prime Visioni e Cinema d'Autore sono incluse in tutti i piani.",
  },
  {
    question: "Posso cambiare piano o durata?",
    answer: "Sì: acquista il nuovo piano quando vuoi, il periodo si somma a quello rimasto e da subito valgono qualità, dispositivi e pubblicità del piano più recente.",
  },
  {
    question: "Devo avere un account?",
    answer: "Sì, Premium è legato al tuo profilo doveguardarlo e ti segue su tutti i dispositivi. Se non hai ancora effettuato l'accesso, te lo chiediamo prima del pagamento.",
  },
  {
    question: "Come pago in sicurezza?",
    answer: "Con carta sulle pagine protette di Stripe, oppure con PayPal quando è attivo. I dati della carta non passano dai nostri server e non vengono salvati da doveguardarlo.",
  },
  {
    question: "Cosa succede alla scadenza?",
    answer: "Torni al piano gratuito: continui a guardare il catalogo, ma perdi sezioni esclusive, qualità superiore e gli altri vantaggi Premium. Puoi riattivarlo in qualsiasi momento da questa pagina.",
  },
];

function PlanCard({ slot, duration, monthlyPlan, active, onSelect }) {
  const plan = slot.adminPlan;
  const available = Boolean(plan?.id);
  const pricing = priceBreakdown(plan, duration, monthlyPlan);
  return (
    <article
      className={`pr-card${slot.featured ? " is-featured" : ""}${active ? " is-active" : ""}${available ? "" : " is-unavailable"}`}
      data-testid={`premium-plan-${slot.key}`}
    >
      {slot.featured ? <span className="pr-card__badge">Più scelto</span> : null}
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
      <p className="pr-card__total">
        {available
          ? (duration.months > 1
            ? <>Totale per {duration.shortLabel}: <strong>{euro(pricing.totalCents)}</strong>
                {pricing.discounted ? <> · risparmi {euro(pricing.savingsCents)} (−{pricing.discountPercent}%)</> : null}</>
            : <>Un solo pagamento, nessun rinnovo automatico.</>)
          : "Non disponibile per questa durata."}
      </p>

      <ul className="pr-card__features">
        <li><CheckRoundedIcon aria-hidden="true" /> Prime Visioni e Cinema d'Autore</li>
        <li><CheckRoundedIcon aria-hidden="true" /> Qualità {slot.quality.toLowerCase()}</li>
        <li><CheckRoundedIcon aria-hidden="true" /> {slot.devices}</li>
        <li><CheckRoundedIcon aria-hidden="true" /> {slot.ads}</li>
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
  const [durationKey, setDurationKey] = useState("month");
  const [selectedKey, setSelectedKey] = useState("pro");
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const plansRef = useRef(null);

  const loadPlans = useCallback(async () => {
    setPlans(null);
    setPlansError(null);
    try {
      const response = await fetch(`${API_URL}/api/public/plans`, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("plans_unavailable");
      const data = await response.json();
      setPlans(Array.isArray(data?.items) ? data.items : []);
      setPaypalEnabled(Boolean(data?.paypal_enabled));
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
  const selectedSlot = slots.find((slot) => slot.key === selectedKey) || slots[0] || null;
  const selectedPlan = selectedSlot?.adminPlan || null;
  const selectedPricing = priceBreakdown(
    selectedPlan, duration, selectedSlot ? monthlyPlanByKey[selectedSlot.key] : null,
  );
  const hasAvailablePlan = slots.some((slot) => slot.adminPlan?.id);

  useEffect(() => {
    if (plans === null || selectedPlan?.id) return;
    const first = slots.find((slot) => slot.adminPlan?.id);
    if (first) setSelectedKey(first.key);
  }, [plans, slots, selectedPlan?.id]);

  const selectDuration = (key) => { setDurationKey(key); setError(null); };
  const selectPlan = (key) => { setSelectedKey(key); setError(null); };
  const scrollToPlans = () => plansRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });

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

  return (
    <main className="pr" data-testid="pricing-page">
      <section className="pr-hero">
        <p className="pr-hero__eyebrow">
          <WorkspacePremiumRoundedIcon aria-hidden="true" /> doveguardarlo Premium
        </p>
        <h1 className="pr-hero__title">Il cinema che ami,<br />senza limiti inutili.</h1>
        <p className="pr-hero__text">
          Sezioni esclusive <strong>Prime Visioni</strong> e <strong>Cinema d'Autore</strong>,
          qualità fino a 1080p e fino a dispositivi illimitati. Paghi solo il periodo
          che scegli: <strong>nessun rinnovo automatico</strong>.
        </p>
        <div className="pr-hero__actions">
          <button type="button" className="pr-btn pr-btn--primary" onClick={scrollToPlans}>
            Scegli il piano
          </button>
          <span className="pr-hero__note">Attivazione immediata · Carta{paypalEnabled ? " e PayPal" : ""}</span>
        </div>
        {user?.is_premium ? (
          <p className="pr-hero__status" role="status"><CheckRoundedIcon aria-hidden="true" /> {premiumLabel(user)}</p>
        ) : null}
      </section>

      <section className="pr-plans" ref={plansRef} aria-labelledby="pr-plans-title">
        <h2 id="pr-plans-title" className="pr-section-title">Scegli piano e durata</h2>
        <p className="pr-section-sub">
          Il prezzo grande è il costo al mese; sotto trovi il totale del periodo.
          Più lungo è il periodo, più risparmi rispetto al mensile.
        </p>

        <div className="pr-durations" role="tablist" aria-label="Durata abbonamento Premium">
          {DURATION_OPTIONS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={durationKey === item.key}
              className={`pr-duration${durationKey === item.key ? " is-active" : ""}`}
              onClick={() => selectDuration(item.key)}
            >
              <span>{item.label}</span>
              {item.saveHint ? <small>{item.saveHint}</small> : <small>nessun vincolo</small>}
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
                  active={selectedKey === slot.key}
                  onSelect={selectPlan}
                />
              ))}
            </div>
          </>
        )}

        <section className="pr-checkout" aria-labelledby="pr-checkout-title">
          <div className="pr-checkout__info">
            <p className="pr-checkout__eyebrow">Riepilogo</p>
            <h3 id="pr-checkout-title">
              {selectedSlot ? `${selectedSlot.name} · ${duration.label}` : "Seleziona un piano"}
            </h3>
            {selectedPlan?.id ? (
              <p className="pr-checkout__total">
                Totale da pagare ora: <strong>{euro(selectedPricing.totalCents)}</strong>
                {duration.months > 1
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
              <li><LockOutlinedIcon aria-hidden="true" /> Pagamento sulle pagine protette di Stripe{paypalEnabled ? " o PayPal" : ""}</li>
            </ul>
            {!userToken() ? <p className="pr-checkout__login">Prima del pagamento ti verrà chiesto di accedere o registrarti.</p> : null}
            {error ? <p className="pr-checkout__error" role="alert">{error}</p> : null}
          </div>
          <div className="pr-checkout__actions">
            <button
              type="button"
              className="pr-btn pr-btn--pay"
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
          </div>
        </section>
      </section>

      <section className="pr-compare" aria-labelledby="pr-compare-title">
        <h2 id="pr-compare-title" className="pr-section-title">Confronta i piani</h2>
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
              <tr><th scope="row">Catalogo Film e Serie TV</th><td>Sì</td><td>Sì</td><td>Sì</td></tr>
              <tr><th scope="row">Prime Visioni e Cinema d'Autore</th><td>Sì</td><td>Sì</td><td>Sì</td></tr>
              <tr><th scope="row">Qualità video</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.quality}</td>)}</tr>
              <tr><th scope="row">Dispositivi</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.devices}</td>)}</tr>
              <tr><th scope="row">Pubblicità</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.ads}</td>)}</tr>
              <tr><th scope="row">Priorità</th>{PLAN_SPECS.map((s) => <td key={s.key}>{s.priority}</td>)}</tr>
              <tr><th scope="row">Rinnovo automatico</th><td>No</td><td>No</td><td>No</td></tr>
            </tbody>
          </table>
        </div>
        <p className="pr-compare__note">Priorità: il livello 1 è il più alto. La qualità effettiva dipende anche dal titolo e dalla connessione.</p>
      </section>

      <section className="pr-sections" aria-labelledby="pr-sections-title">
        <h2 id="pr-sections-title" className="pr-section-title">Le sezioni esclusive</h2>
        <p className="pr-section-sub">Due selezioni curate dalla redazione, riservate agli abbonati Premium.</p>
        <div className="pr-sections__grid">
          <article className="pr-section-card">
            <span className="pr-section-card__icon"><LocalMoviesOutlinedIcon aria-hidden="true" /></span>
            <h3>Prime Visioni</h3>
            <p>Le uscite più attese, selezionate ogni settimana: i titoli del momento in anteprima per gli abbonati.</p>
            <Link to="/p/prime-visioni">Scopri Prime Visioni</Link>
          </article>
          <article className="pr-section-card">
            <span className="pr-section-card__icon"><MovieCreationOutlinedIcon aria-hidden="true" /></span>
            <h3>Cinema d'Autore</h3>
            <p>Registi, classici e capolavori indipendenti scelti a mano: un percorso curato tra i grandi maestri.</p>
            <Link to="/p/cinema-d-autore">Scopri Cinema d'Autore</Link>
          </article>
          <article className="pr-section-card">
            <span className="pr-section-card__icon"><MovieFilterOutlinedIcon aria-hidden="true" /></span>
            <h3>Tutto il catalogo</h3>
            <p>Film e serie TV del catalogo doveguardarlo, con la qualità e i dispositivi del piano che scegli.</p>
            <Link to="/archivio">Vai al catalogo</Link>
          </article>
        </div>
        <div className="pr-perks">
          <span><HdOutlinedIcon aria-hidden="true" /> Fino a 1080p con Pro e Unlimited</span>
          <span><DevicesOutlinedIcon aria-hidden="true" /> Fino a dispositivi illimitati</span>
          <span><BlockOutlinedIcon aria-hidden="true" /> Senza pubblicità con Pro e Unlimited</span>
          <span><CalendarMonthOutlinedIcon aria-hidden="true" /> 1, 3, 6 o 12 mesi, senza rinnovo automatico</span>
        </div>
      </section>

      <section className="pr-how" aria-labelledby="pr-how-title">
        <h2 id="pr-how-title" className="pr-section-title">Come funziona</h2>
        <ol className="pr-how__steps">
          <li><strong>1 · Scegli</strong><span>Piano e durata: il totale è sempre chiaro prima di pagare.</span></li>
          <li><strong>2 · Accedi</strong><span>Premium si lega al tuo account doveguardarlo.</span></li>
          <li><strong>3 · Paga</strong><span>Carta con Stripe{paypalEnabled ? " o PayPal" : ""}, sulle pagine protette del fornitore.</span></li>
          <li><strong>4 · Guarda</strong><span>Attivazione immediata, fino alla scadenza scelta.</span></li>
        </ol>
      </section>

      <section className="pr-faq" aria-labelledby="pr-faq-title">
        <h2 id="pr-faq-title" className="pr-section-title">Domande frequenti</h2>
        <div className="pr-faq__list">
          {FAQS.map((faq) => (
            <details key={faq.question} className="pr-faq__item">
              <summary>{faq.question}</summary>
              <p>{faq.answer}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="pr-footer">
        <p>doveguardarlo Premium · Pagamento una tantum, nessun rinnovo automatico.</p>
        <nav aria-label="Collegamenti utili">
          <Link to="/">Home</Link>
          <Link to="/archivio">Catalogo</Link>
          <Link to="/p/prime-visioni">Prime Visioni</Link>
          <Link to="/p/cinema-d-autore">Cinema d'Autore</Link>
          <Link to="/privacy">Privacy e cookie</Link>
        </nav>
        <p className="pr-footer__copy">doveguardarlo © {new Date().getFullYear()}</p>
      </footer>
    </main>
  );
}

export default Component;
