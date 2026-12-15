// @ts-nocheck
// Entry point of the admin bundle: loaded on demand so the public app never ships admin code.
import { ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import { AuthProvider, ProtectedRoute, AdminLayout, LoginPage } from "src/admin";
import AdminReadOnlyGuard from "src/admin/components/AdminReadOnlyGuard";
import adminTheme from "src/admin/adminTheme";
import SessionGuards from "src/components/auth/SessionGuards";

function AdminTheme({ children }) {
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
