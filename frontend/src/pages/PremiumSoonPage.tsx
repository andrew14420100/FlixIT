// @ts-nocheck
/**
 * Pagina Premium attiva: /premium mostra piani, vantaggi e pagamento.
 * Impostando PREMIUM_ENABLED = false si torna temporaneamente all'avviso
 * "non ancora disponibile", senza toccare rotte o pagina dei piani.
 */
import { lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import "./premium-soon.css";

const PricingPage = lazy(() => import("src/pages/PricingPage"));

export const PREMIUM_ENABLED = true;

export function PremiumSoon() {
  const navigate = useNavigate();
  return (
    <div className="ps" data-testid="premium-soon">
      <div className="ps__card">
        <div className="ps__glow" aria-hidden="true" />
        <span className="ps__icon" aria-hidden="true"><WorkspacePremiumRoundedIcon sx={{ fontSize: 38 }} /></span>
        <span className="ps__badge">Premium</span>
        <h1 className="ps__title">Non è ancora disponibile</h1>
        <p className="ps__text">
          Stiamo preparando <strong>doveguardarlo Premium</strong>. Sarà disponibile <strong>il prima possibile</strong>:
          ti avviseremo con una notifica appena sarà attivo.
        </p>
        <p className="ps__text ps__text--soft">Nel frattempo puoi usare gratis tutto il sito.</p>
        <button type="button" className="ps__cta" onClick={() => navigate("/")} data-testid="premium-soon-home">
          <ArrowBackRoundedIcon sx={{ fontSize: 20 }} /> Torna alla Home
        </button>
      </div>
    </div>
  );
}

export function Component() {
  if (PREMIUM_ENABLED) {
    return (
      <Suspense fallback={(
        <div role="status" aria-label="Caricamento della pagina Premium" style={{ minHeight: "70vh", display: "grid", placeItems: "center", color: "rgba(235,235,245,.64)", fontFamily: "var(--flixit-font, Inter, sans-serif)", fontSize: 15 }}>
          Caricamento Premium…
        </div>
      )}>
        <PricingPage />
      </Suspense>
    );
  }
  return <PremiumSoon />;
}

export default Component;
