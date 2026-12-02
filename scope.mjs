import { ADMIN_ID } from './users.mjs';
// Vista del estado según el rol: el administrador ve todo; cada vendedor, solo lo suyo.
export const isAdmin = user => user?.role === 'admin';
export function ownsOperation(user, o) { return (o.userId || ADMIN_ID) === user.id; }
export function scopeState(user, s) {
  if (isAdmin(user)) return s;
  const mine = new Set(s.operations.filter(o => o.type === 'sale' && ownsOperation(user, o)).map(o => o.id));
  const saleKeys = new Set(), norm = v => String(v || '').trim().toLowerCase();
  for (const o of s.operations) if (mine.has(o.id)) { if (o.client?.phone) saleKeys.add('p:' + o.client.phone); if (o.client?.name) saleKeys.add('n:' + norm(o.client.name)); }
  const { loans, financeBaseline, legacy, inbox, ...rest } = s;
  return {
    ...rest,
    // Sin saldos del negocio: solo lo necesario para elegir dónde se cobra.
    wallets: s.wallets.map(w => w.providerId ? w : { ...w, balance: '0.000000', hiddenBalance: true }),
    clients: (s.clients || []).filter(c => c.ownerId === user.id || saleKeys.has('p:' + c.phone) || saleKeys.has('n:' + norm(c.name))),
    accounts: (s.accounts || []).filter(a => a.ownerId === user.id || mine.has(a.saleId)),
    loans: [], financeBaseline: null, legacy: null, inbox: []
  };
}
export const canSeeAccount = (user, account) => isAdmin(user) || account?.ownerId === user.id;
export function operationsOf(user, ops) {
  const mine = new Set(ops.filter(o => ownsOperation(user, o)).map(o => o.id));
  return ops.filter(o => mine.has(o.id) || mine.has(o.reverses));
}
