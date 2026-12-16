// @ts-nocheck
// Entry point of the admin bundle: loaded on demand so the public app never ships admin code.
// I fogli admin si importano QUI, prima delle pagine: così sono nel chunk admin
// anche per login/caricamento (dove AdminLayout non è ancora montato) e l'ordine
// è garantito — prima la shell (admin-v2), poi il design system (admin-design),
// che a parità di specificità deve vincere. AdminLayout li reimporta: il bundler
// li include una volta sola.
import "./components/admin-v2.css";
import "./components/admin-design.css";
import { useEffect } from "react";
import { ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import { AuthProvider, ProtectedRoute, AdminLayout, LoginPage } from "src/admin";
import AdminReadOnlyGuard from "src/admin/components/AdminReadOnlyGuard";
import adminTheme from "src/admin/adminTheme";
import SessionGuards from "src/components/auth/SessionGuards";

function AdminTheme({ children }) {
  // html.ax-html accende token --ax-*, sfondo home e regole per i portali MUI
  // (dropdown, modali, toast) che vivono fuori da .ax. Sta qui, non solo in
  // AdminLayout, così vale anche su login, caricamento e guardie di sessione.
  // Alla smontatura (uscita verso il sito pubblico) la classe si toglie.
  useEffect(() => {
    document.documentElement.classList.add("ax-html");
    return () => document.documentElement.classList.remove("ax-html");
  }, []);
  return (
    <ThemeProvider theme={adminTheme}>
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
}

export function AdminShell() {
  return (
    <AdminTheme>
      <AuthProvider>
        <ProtectedRoute>
          <AdminLayout />
        </ProtectedRoute>
        {/* Password da cambiare: la finestra obbligatoria compare anche nel pannello,
            che finché non la si cambia riceve 403 dalle API admin. */}
        <SessionGuards />
      </AuthProvider>
    </AdminTheme>
  );
}

export function AdminLoginShell() {
  return (
    <AdminTheme>
      <AuthProvider>
        <LoginPage />
      </AuthProvider>
    </AdminTheme>
  );
}

export { AdminReadOnlyGuard };
export {
  DashboardPage, ContentsPage, HeroPage, SectionsPage, MenuPage, LogsPage, SettingsPage, ArtworkPage, TrailersPage,
  UsersPage, TeamPage, SecurityPage, TicketsPage, PlansPage, AdsPage, PremiumPagesPage, ComingSoonAdminPage, PaymentsPage,
} from "src/admin";

export { default as StudioPage } from './pages/StudioPage';
export { default as TelegramPage } from './pages/TelegramPage';
export { default as WatchVideosPage } from './pages/WatchVideosPage';
export { default as TitleRequestsPage } from './pages/TitleRequestsPage';
