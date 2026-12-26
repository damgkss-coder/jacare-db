import { ADMIN_ID } from './users.mjs';
// Vista del estado según el rol: el administrador ve todo; cada vendedor, solo lo suyo.
export const isAdmin = user => user?.role === 'admin';
export function ownsOperation(user, o) { return (o.userId || ADMIN_ID) === user.id; }
// Las pantallas de vendedor leen sus cifras y fichas históricas, no las fuentes de compra
// ni el inventario o los movimientos de capital. El Portal usa una proyección independiente.
const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(obj,k)).map(k=>[k,obj[k]]));
const customerFields=['name','phone'];
const saleFields=['id','type','originalType','reverses','date','recordedAt','saleDate','expiresAt','historical',
  'userId','userName','product','serviceType','costEvidence','quantity','unitCost','unitPrice','pricePending',
  'received','receivedCurrency','cost','costCurrency','costBOB','costUSDT','feeUSDT','incomeBOB','incomeUSDT',
  'profitBOB','profitUSDT','rate','comboCostBasis'];
const comboFields=['number','product','serviceType','cost','costBOB','costCurrency','purchasedAt','expiresAt'];
const accountFields=['id','code','saleId','product','accountType','username','purchasedAt','expiresAt','cost',
  'currency','rate','costBOB','createdAt','updatedAt','archived','cancelled','historical','ownerId',
  'comboItem','comboName','comboDate','comboCostBasis','hasPassword','hasPin'];
export function scopeState(user, s) {
  if (isAdmin(user)) return s;
  const own=operationsOf(user,s.operations);
  const mine=new Set(own.filter(o=>o.type==='sale').map(o=>o.id));
  const salePhones=new Set(own.filter(o=>mine.has(o.id)&&o.client?.phone).map(o=>o.client.phone));
  return {
    ...pick(s,['schemaVersion','revision']),
    settings:pick(s.settings||{},['rate','brand','rateHistory']),
    operationCount:own.length===s.operations.length?(s.operationCount??own.length):own.length,
    operations:own.filter(o=>o.type==='sale'||(o.type==='reversal'&&mine.has(o.reverses)))
      .map(o=>({...pick(o,saleFields),...(o.client?{client:pick(o.client,customerFields)}:{}),
        ...(Array.isArray(o.comboItems)?{comboItems:o.comboItems.map(item=>pick(item,comboFields))}:{})})),
    wallets:[],
    // Solo los contactos propios y los legados sin dueño que coinciden por teléfono exacto.
    clients:(s.clients||[]).filter(c=>c.ownerId===user.id||(!c.ownerId&&c.phone&&salePhones.has(c.phone)))
      .map(c=>pick(c,['id','ownerId',...customerFields])),
    accounts:(s.accounts||[]).filter(a=>!a.personal&&(a.ownerId===user.id||mine.has(a.saleId)))
      .map(a=>({...pick(a,accountFields),...(a.client?{client:pick(a.client,customerFields)}:{})})),
    providers:[],offers:[],inventory:[],loans:[],financeBaseline:null,legacy:null,inbox:[],
  };
}
export const canSeeAccount = (user, account) => isAdmin(user) || (!!account&&!account.personal&&account.ownerId === user.id);
export function operationsOf(user, ops) {
  const mine = new Set(ops.filter(o => ownsOperation(user, o)).map(o => o.id));
  return ops.filter(o => mine.has(o.id) || mine.has(o.reverses));
}
