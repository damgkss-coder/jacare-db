import {offerUrl} from './offer-links.mjs';

export const COMPARE_RATE = 13;
const platforms = ['tecno','sky'];
const hosts = {
  tecno: new Set(['tecnoplataformas.com','www.tecnoplataformas.com','streamingtecno.com','www.streamingtecno.com']),
  sky: new Set(['skystreaming.com.pe','www.skystreaming.com.pe'])
};
const currencies = new Set(['USD','USDT','BOB','PEN','CREDIT']);
const units = new Set(['dias','meses','unico','pendiente']);
const limit = 2500;
const clean = (v,n) => typeof v === 'string' ? v.trim().slice(0,n) : '';
const norm = v => v.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const keyFor = o => o.supplier + ':' + o.sourceId;
const missingDate = x => !/^\d{4}-\d{2}-\d{2}$/.test(x) || !Number.isFinite(Date.parse(x)) || new Date(x).toISOString().slice(0,10) !== x;
const bad = (i,message) => { throw Error('Fila ' + (i+1) + ': ' + message); };
const unitLabel = {dias:'días',meses:'meses',unico:'pago único',pendiente:'plazo no confirmado'};
function parseOffer(raw,i){
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad(i,'oferta inválida.');
  const supplier = clean(raw.supplier,10);
  if (!platforms.includes(supplier)) bad(i,'proveedor no válido.');
  const sourceId = clean(raw.sourceId,150);
  const product = clean(raw.product,120);
  const variant = clean(raw.variant,180);
  if (!sourceId || !product || !variant) bad(i,'faltan el ID, producto o modalidad.');
  const unit = raw.unit || 'pendiente';
  const duration = raw.duration == null ? null : Number(raw.duration);
  if (!units.has(unit) || (unit==='dias'||unit==='meses') && (!Number.isSafeInteger(duration)||duration<1||duration>10000)) bad(i,'plazo inválido.');
  const currency = clean(raw.currency,10);
  const price = raw.price == null || raw.price === '' ? null : Number(raw.price);
  if (!currencies.has(currency) || price!==null && (!Number.isFinite(price)||price<=0||price>1000000)) bad(i,'precio o moneda inválidos.');
  const observedAt = clean(raw.observedAt,20)||null;
  if (observedAt!==null && missingDate(observedAt)) bad(i,'fecha de observación inválida.');
  let url;
  try {
    url = new URL(offerUrl(raw.url));
    if (!hosts[supplier].has(url.hostname)||url.port) throw Error('host');
  } catch { bad(i,'enlace de origen inválido para este proveedor.'); }
  return {
    supplier,sourceId,product,variant,unit,duration:(unit==='dias'||unit==='meses')?duration:null,price,currency,observedAt,url:url.href,
    matchKey:clean(raw.matchKey,120), category:clean(raw.category,80)||'Otros',
    seller:clean(raw.seller,100), description:clean(raw.description,1800),
    guarantee:clean(raw.guarantee,400), availability:clean(raw.availability,180),
    renewal:clean(raw.renewal,300), delivery:clean(raw.delivery,400),
    conditions:clean(raw.conditions,1000),
  };
}

export function mergeSupplierComparison(previous,payload){
  if (!payload || payload.version!==1 || !Array.isArray(payload.offers) || !payload.offers.length || payload.offers.length>limit)
    throw Error('Se necesita un JSON versión 1 con entre 1 y ' + limit + ' ofertas.');
  const incoming = payload.offers.map(parseOffer);
  const merged = new Map((previous?.offers||[]).map(o=>[keyFor(o),o]));
  const unique = new Set();
  let inserted=0, updated=0, stale=0;
  for (const offer of incoming) {
    const k = keyFor(offer);
    if(unique.has(k))throw Error('El archivo repite un identificador de oferta para el mismo proveedor.');
    unique.add(k);
    const prior = merged.get(k);
    if(prior?.observedAt && (!offer.observedAt || prior.observedAt>offer.observedAt)){stale++;continue;}
    if(prior)updated++;else inserted++;
    merged.set(k,offer);
  }
  if(merged.size>limit)throw Error('Límite de ' + limit + ' ofertas guardadas.');
  return {dataset:{version:1,offers:[...merged.values()]},inserted,updated,stale};
}

const convert = (price,currency) => {
  if (price===null) return null;
  const factor = currency==='BOB'?1:(currency==='USDT'||currency==='USD')?COMPARE_RATE:null;
  return factor===null?null:Math.round((price*factor+Number.EPSILON)*100)/100;
};

export function supplierComparisonView(dataset){
  const rows = new Map();
  const stats = {tecno:{offers:0,detail:0,latest:null},sky:{offers:0,detail:0,latest:null}};
  for (const o of dataset?.offers||[]) {
    const detail = !!o.description;
    const k = o.matchKey && o.unit!=='pendiente'
      ? JSON.stringify([norm(o.product),o.unit==='dias'&&o.duration===30?'meses':o.unit,o.unit==='dias'&&o.duration===30?1:o.duration,norm(o.matchKey)])
      : JSON.stringify([o.supplier,o.sourceId]);
    const month = o.unit==='dias' && o.duration===30;
    const productTermKey = JSON.stringify([norm(o.product),month?'meses':o.unit,month?1:o.duration]);
    if(!rows.has(k))rows.set(k,{key:k,productTermKey,product:o.product,category:o.category,variant:o.variant,unit:month?'meses':o.unit,duration:month?1:o.duration,tecno:[],sky:[]});
    const group=rows.get(k);
    group[o.supplier].push({...o,priceBob:convert(o.price,o.currency),detail});
    const summary=stats[o.supplier];summary.offers++;if(detail)summary.detail++;if(o.observedAt && (!summary.latest||summary.latest<o.observedAt))summary.latest=o.observedAt;
  }
  const sorted=[...rows.values()].sort((a,b)=>a.product.localeCompare(b.product,'es') || ((a.duration||1e6)*(a.unit==='meses'?30:1)-(b.duration||1e6)*(b.unit==='meses'?30:1)) || a.variant.localeCompare(b.variant,'es'));
  for(const r of sorted) {
    r.term = r.duration ? r.duration + ' ' + (r.duration===1 ? (r.unit==='meses'?'mes':'día') : unitLabel[r.unit]) : unitLabel[r.unit];
    r.state = r.tecno.length && r.sky.length ? 'both' : r.tecno.length ? 'tecno' : 'sky';
  }
  return {version:1,rate:COMPARE_RATE,rows:sorted,stats};
}
