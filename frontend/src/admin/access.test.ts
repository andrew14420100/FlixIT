// @ts-nocheck
import { resolveFullAdmin } from './access';

describe('resolveFullAdmin', () => {
  it('usa il campo esplicito del backend nuovo', () => {
    expect(resolveFullAdmin({ role: 'admin', is_full_admin: true, admin_role: { id: 'personalizzato' } })).toBe(true);
    expect(resolveFullAdmin({ role: 'admin', is_full_admin: false, admin_role: { id: 'completo' } })).toBe(false);
  });

  it('mostra Team al superadmin con backend vecchio senza is_full_admin', () => {
    expect(resolveFullAdmin({ role: 'superadmin', admin_role: null, permissions: { users_view: true } })).toBe(true);
    expect(resolveFullAdmin({ role: 'superadmin' })).toBe(true);
  });

  it('mostra Team all admin storico o completo con backend vecchio', () => {
    expect(resolveFullAdmin({ role: 'admin', admin_role: null })).toBe(true);
    expect(resolveFullAdmin({ role: 'admin', permissions: {} })).toBe(true);
    expect(resolveFullAdmin({ role: 'admin', admin_role: { id: 'completo' }, permissions: { users_view: true } })).toBe(true);
    expect(resolveFullAdmin({ role: 'admin', permissions: { users_view: true, security_view: true } })).toBe(true);
  });

  it('nasconde Team all editor quando ruolo o permessi limitati sono noti', () => {
    expect(resolveFullAdmin({ role: 'admin', admin_role: { id: 'redazione' }, permissions: { catalog_view: true } })).toBe(false);
    expect(resolveFullAdmin({ role: 'admin', admin_role_id: 'redazione' })).toBe(false);
    expect(resolveFullAdmin({ role: 'admin', permissions: { catalog_view: true, users_view: false } })).toBe(false);
  });

  it('non concede Team a utenti normali o risposte vuote', () => {
    expect(resolveFullAdmin({ role: 'user', permissions: { users_view: true } })).toBe(false);
    expect(resolveFullAdmin(null)).toBe(false);
    expect(resolveFullAdmin({}, 'superadmin')).toBe(true);
  });
});
