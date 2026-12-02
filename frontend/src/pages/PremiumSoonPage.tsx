// @ts-nocheck
/**
 * Premium non ancora attivo: al posto della pagina dei piani si mostra un avviso.
 * L'amministratore continua a vedere la pagina vera per poterla preparare.
 */
import { lazy, Suspense } from "react";
import { useNavigate } from "react-router-dom";
import WorkspacePremiumRoundedIcon from "@mui/icons-material/WorkspacePremiumRounded";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import { isAdminViewer } from "src/config/release";
import "./premium-soon.css";

const PricingPage = lazy(() => import("src/pages/PricingPage"));

export const PREMIUM_ENABLED = false;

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
  if (PREMIUM_ENABLED || isAdminViewer()) {
    return (
      <Suspense fallback={null}>
        <PricingPage />
      </Suspense>
    );
  }
  return <PremiumSoon />;
}

export default Component;
