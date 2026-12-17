// @ts-nocheck
import "src/components/flixit-ui.css";
import { Navigate, Outlet, createBrowserRouter, useParams } from "react-router-dom";
import { MAIN_PATH } from "src/constant";
import MainLayout from "src/layouts/MainLayout";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { isActiveAdminSessionNonce } from "src/utils/adminSession";

const adminChunk = () => import("src/admin/lazyRoutes");
const adminPage = (name) => () => adminChunk().then((m) => ({ Component: m[name] }));
const adminReadOnlyPage = (name, editPermission) => async () => {
  const m = await adminChunk();
  const Page = m[name];
  const Guard = m.AdminReadOnlyGuard;
  return {
    Component: () => (
      <Guard editPermission={editPermission}>
        <Page />
      </Guard>
    ),
  };
};

function isHomeRoute(pathname = "") {
  const raw = String(pathname || "/");
  const path = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  return (
    path === "/" ||
    path === `/${MAIN_PATH.browse}` ||
    path === "/film" ||
    path === "/cinema" ||
    path === "/serie-tv" ||
    path === "/serie" ||
    path === `/${MAIN_PATH.browse}/genre/movie` ||
    path === `/${MAIN_PATH.browse}/genre/tv` ||
    path === `/${MAIN_PATH.browse}/latest` ||
    path === `/${MAIN_PATH.browse}/trending`
  );
}

const initialHomeChunk =
  typeof window !== "undefined" && isHomeRoute(window.location.pathname)
    ? import("src/pages/HomePage")
    : null;
const homePage = () => initialHomeChunk || import("src/pages/HomePage");

function ErrorPage() {
  return (
    <Box className="fx-error" data-testid="error-page">
      <Box className="fx-error__card">
        <Typography className="fx-error__code">404</Typography>
        <Typography component="h1" className="fx-error__title">Pagina non trovata</Typography>
        <Typography className="fx-error__text">Il link potrebbe essere sbagliato oppure la pagina non esiste più.</Typography>
        <Box className="fx-error__actions">
          <a href="/" className="fx-btn fx-btn--primary" data-testid="error-home">Torna alla Home</a>
          <button type="button" className="fx-btn fx-btn--glass" onClick={() => window.history.back()} data-testid="error-back">Indietro</button>
        </Box>
      </Box>
    </Box>
  );
}

function AdminSessionGate() {
  const { adminSession } = useParams();
  if (!isActiveAdminSessionNonce(adminSession)) {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}

const router = createBrowserRouter([
  {
    path: "/",
    element: <MainLayout />,
    errorElement: <ErrorPage />,
    // React Router 7: mentre arriva il pezzo della prima pagina non si mostra nulla (come prima),
    // dichiarandolo esplicitamente (senza, la console segnala l'assenza di HydrateFallback).
    HydrateFallback: () => null,
    children: [
      { index: true, lazy: homePage },
      // Vecchio indirizzo della home: porta alla radice del sito.
      { path: MAIN_PATH.browse, element: <Navigate to="/" replace /> },
      { path: `${MAIN_PATH.browse}/genre/movie`, lazy: homePage },
      { path: `${MAIN_PATH.browse}/genre/tv`, lazy: homePage },
      { path: `${MAIN_PATH.browse}/latest`, lazy: homePage },
      { path: `${MAIN_PATH.browse}/trending`, lazy: homePage },
      { path: "my-list", lazy: () => import("src/pages/MyListPage") },
      { path: "film", lazy: () => import("src/pages/FilmPage") },
      { path: "serie-tv", lazy: () => import("src/pages/SeriePage") },
      { path: "archivio", lazy: () => import("src/pages/ArchivePage") },
      { path: "piattaforma/:slug", lazy: () => import("src/pages/PlatformPage") },
      { path: "piattaforme", lazy: () => import("src/pages/PlatformPage").then((m) => ({ Component: m.PlatformsIndex })) },
      { path: "archivio-locale", lazy: () => import("src/pages/LocalLibraryPage") },
      { path: "cinema", lazy: () => import("src/pages/CinemaHubPage") },
      { path: "serie", lazy: () => import("src/pages/SeriePage") },
      { path: "p/:slug", lazy: () => import("src/pages/PremiumPage") },
      { path: "premium", lazy: () => import("src/pages/PremiumSoonPage") },
      { path: "premium/success", lazy: () => import("src/pages/PaymentResultPage") },
      { path: "premium/paypal-return", lazy: () => import("src/pages/PaymentResultPage") },
      { path: "premium/cancel", lazy: () => import("src/pages/PaymentResultPage") },
      { path: "richiedi-un-titolo", lazy: () => import("src/pages/TitleRequestPage") },
      { path: `${MAIN_PATH.browse}/:mediaType/:id`, lazy: () => import("src/pages/DetailPage") },
      { path: MAIN_PATH.genreExplore, children: [{ path: ":genreId", lazy: () => import("src/pages/GenreExplore") }] },
      { path: `${MAIN_PATH.watch}/:mediaType/:id`, lazy: () => import("src/pages/WatchPage") },
      { path: MAIN_PATH.watch, lazy: () => import("src/pages/WatchPage") },
      { path: "account", lazy: () => import("src/pages/AccountPage") },
      { path: "privacy", lazy: () => import("src/pages/PrivacyPage") },
      { path: "termini", lazy: () => import("src/pages/TermsPage") },
      { path: "termini-e-condizioni", element: <Navigate to="/termini" replace /> },
    ],
  },
  // Accesso e registrazione: pagine vere, a schermo intero.
  { path: "/accedi", lazy: () => import("src/pages/AuthPage"), errorElement: <ErrorPage /> },
  { path: "/registrati", lazy: () => import("src/pages/AuthPage"), errorElement: <ErrorPage /> },
  // Onboarding prima registrazione: nome profilo + icona (schermo intero).
  { path: "/benvenuto", lazy: () => import("src/pages/ProfileOnboardingPage"), errorElement: <ErrorPage /> },
  { path: "/invito/:token", lazy: () => import("src/pages/InvitePage"), errorElement: <ErrorPage /> },
  { path: "/admin", element: <Navigate to="/" replace /> },
  {
    path: "/admin/:adminSession",
    element: <AdminSessionGate />,
    errorElement: <ErrorPage />,
    children: [
      {
        lazy: adminPage("AdminShell"),
        children: [
          // Sezioni tolte (non gestiscono nulla: contents/settings/artwork/trailers/
          // ads/coming-soon e, da v2.48.8, sections/menu/premium-pages):
          // riportano alla panoramica. Pagamenti/Criptovalute sono rotte vere.
          { index: true, lazy: adminPage("DashboardPage") },
          { path: "dashboard", element: <Navigate to=".." replace relative="path" /> },
          { path: "contents", element: <Navigate to=".." replace relative="path" /> },
          { path: "studio", lazy: adminPage("StudioPage") },
          { path: "hero", lazy: adminReadOnlyPage("HeroPage", "home_edit") },
          { path: "sections", element: <Navigate to=".." replace relative="path" /> },
          { path: "menu", element: <Navigate to=".." replace relative="path" /> },
          { path: "settings", element: <Navigate to=".." replace relative="path" /> },
          { path: "artwork", element: <Navigate to=".." replace relative="path" /> },
          { path: "trailers", element: <Navigate to=".." replace relative="path" /> },
          { path: "telegram", lazy: adminPage("TelegramPage") },
          { path: "video-guarda", lazy: adminPage("WatchVideosPage") },
          { path: "logs", lazy: adminPage("LogsPage") },
          { path: "users", lazy: adminPage("UsersPage") },
          { path: "team", lazy: adminPage("TeamPage") },
          { path: "security", lazy: adminPage("SecurityPage") },
          { path: "tickets", lazy: adminPage("TicketsPage") },
          { path: "richieste-titoli", lazy: adminPage("TitleRequestsPage") },
          { path: "plans", lazy: adminPage("PlansPage") },
          { path: "ads", element: <Navigate to=".." replace relative="path" /> },
          { path: "premium-pages", element: <Navigate to=".." replace relative="path" /> },
          { path: "coming-soon", element: <Navigate to=".." replace relative="path" /> },
          { path: "payments", lazy: adminPage("PaymentsPage") },
          { path: "crypto", lazy: adminPage("CryptoPage") },
        ],
      },
    ],
  },
  { path: "*", element: <ErrorPage /> },
]);

function canWarmLikelyNextRoutes() {
  if (typeof navigator === "undefined") return true;
  const connection =
    (navigator as any).connection ||
    (navigator as any).mozConnection ||
    (navigator as any).webkitConnection;
  if (!connection) return true;
  if (connection.saveData) return false;
  const effectiveType = String(connection.effectiveType || "").toLowerCase();
  return effectiveType !== "slow-2g" && effectiveType !== "2g";
}

if (typeof window !== "undefined" && isHomeRoute(window.location.pathname)) {
  const warmLikelyNextRoutes = () => {
    if (!canWarmLikelyNextRoutes() || document.visibilityState === "hidden") return;
    // Solo la scheda: dalla home si passa quasi sempre da lì. La pagina di riproduzione porta con sé
    // hls.js (176 kB compressi) e i moduli del player, inutili finché non si preme play.
    import("src/pages/DetailPage").catch(() => {});
  };

  const scheduleWarm = () => {
    if (!canWarmLikelyNextRoutes()) return;
    if ("requestIdleCallback" in window) {
      (window as any).requestIdleCallback(warmLikelyNextRoutes, { timeout: 6000 });
    } else {
      window.setTimeout(warmLikelyNextRoutes, 4000);
    }
  };

  if (document.readyState === "complete") {
    scheduleWarm();
  } else {
    window.addEventListener("load", scheduleWarm, { once: true });
  }
}

export default router;
