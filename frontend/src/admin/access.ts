// @ts-nocheck
/**
 * Compatibilità permessi admin tra frontend nuovo e backend precedente.
 *
 * Il backend nuovo dichiara esplicitamente `is_full_admin`. Quello vecchio
 * restituiva solo ruolo, ruolo amministrativo e mappa dei permessi: in quel
 * caso il superadmin e l'admin storico/completo devono comunque vedere Team,
 * mentre un editor (ruolo amministrativo limitato o permessi parziali noti)
 * deve restare senza le sezioni riservate.
 */
export function resolveFullAdmin(data: any, fallbackRole?: string | null): boolean {
  if (typeof data?.is_full_admin === 'boolean') return data.is_full_admin;
  if (typeof data?.isFullAdmin === 'boolean') return data.isFullAdmin;

  const role = data?.role || fallbackRole;
  if (role === 'superadmin') return true;
  if (role !== 'admin') return false;

  const adminRoleId = data?.admin_role?.id || data?.admin_role_id || null;
  if (adminRoleId) return adminRoleId === 'completo';

  const permissions = data?.permissions;
  if (!permissions || typeof permissions !== 'object') return true;
  const values = Object.values(permissions);
  // Admin storico senza mappa (o mappa vuota del vecchio backend): completo.
  // Se invece i permessi sono noti e parziali, è un ruolo limitato: niente Team.
  return values.length === 0 || values.every(Boolean);
}
