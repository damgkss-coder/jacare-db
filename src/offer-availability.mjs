// Availability is a read-only observation, never a change to an inventory lot.
import { productLink } from './offer-links.mjs';

export const OFFER_FRESHNESS_MS=60*60*1000;
const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:null;
const count=v=>(typeof v==='number'&&Number.isSafeInteger(v)||typeof v==='string'&&/^\d{1,10}$/.test(v.trim()))&&Number(v)>=0&&Number(v)<=1e9?Number(v):null;
const currency=v=>typeof v==='string'&&['USD','USDT','BOB','CREDIT','NGN'].includes(v.toUpperCase())?v.toUpperCase():null;
const price=v=>(typeof v==='string'||typeof v==='number')&&/^\d{1,9}(?:\.\d{1,6})?$/.test(String(v))&&Number(v)>0?String(v):null;
const explicit=v=>['available','out_of_stock','unavailable'].includes(v)?v:null;

function canonicalOfferUrl(v,providerUrl){
  const verifiedType=productLink(v,providerUrl);
  if(!verifiedType)return null;
  try{
    const u=new URL(verifiedType);
    if(u.port||u.hash)return null;
    u.hash='';
    if(u.pathname.length>1)u.pathname=u.pathname.replace(/\/$/,'');
    return u.href;
  }catch{return null;}
}

const project=(row,source)=>({
  ...(source==='api'?{sourceId:typeof row.sourceId==='string'?row.sourceId.slice(0,180):''}
    :{url:canonicalOfferUrl(row.url),purchaseUrl:canonicalOfferUrl(row.purchaseUrl)}),
  stock:count(row.stock),
  price:price(row.price),
  currency:currency(row.currency),
  explicitAvailability:explicit(row.explicitAvailability??row.availabilitySignal)
});

export function catalogObservations(candidates,source){
  return (Array.isArray(candidates)?candidates:[]).slice(0,500)
    .filter(row=>row&&typeof row==='object').map(row=>project(row,source))
    .filter(row=>source==='api'?row.sourceId:row.url||row.purchaseUrl);
}

export function observedStatus(row){
  if(!row)return 'pending';
  const n=count(row.stock),signal=explicit(row.explicitAvailability??row.availabilitySignal);
  // Conflicting fields or an availability label alone do not establish a count.
  if(n!==null&&((n===0&&signal==='available')||(n>0&&['unavailable','out_of_stock'].includes(signal))))return 'pending';
  if(n===0||signal==='out_of_stock')return 'out_of_stock';
  if(signal==='unavailable')return 'unavailable';
  if(n>0||signal==='available')return 'available';
  return 'pending';
}

function indexCatalog(obs,key,indexes){
  if(indexes?.has(obs))return indexes.get(obs);
  const index=new Map();
  for(const row of obs)for(const value of new Set(key(row).filter(Boolean))){
    index.set(value,index.has(value)?null:row);
  }
  indexes?.set(obs,index);
  return index;
}

function apiObservation(offer,provider,conn,indexes){
  const previous=provider.apiObservation;
  const stored=previous?.kind===conn.kind&&previous.id===conn.id&&previous.checkedAt===conn.lastSyncedAt?previous:null;
  const legacy=provider.scan?.source==='api'&&provider.scan.checkedAt===conn.lastSyncedAt?provider.scan:null;
  const manual=stored||legacy;
  const scheduled=provider.catalogSchedule?.integrationId===conn.id&&provider.catalogSchedule?.version===provider.apiConnection?.version&&
    ['generic','canboso'].includes(conn.kind)&&!['missing','authentication'].includes(conn.status)?provider.catalogSchedule:null;
  const manualAt=stamp(manual?.checkedAt);
  const scheduledAt=stamp(scheduled?.lastSyncedAt);
  const preferScheduled=scheduledAt&&(!manualAt||Date.parse(scheduledAt)>Date.parse(manualAt));
  const catalog=preferScheduled?scheduled:manual, at=preferScheduled?scheduledAt:manualAt;
  const checkedAt=stamp(conn.checkedAt);
  const schedulerChecked=stamp(scheduled?.checkedAt);
  const newestIsScheduler=schedulerChecked&&(!checkedAt||Date.parse(schedulerChecked)>Date.parse(checkedAt));
  let details=catalog?.observations;
  if(!details&&catalog?.candidates){
    details=indexes?.legacy?.get(catalog.candidates)||catalogObservations(catalog.candidates,'api');
    indexes?.legacy?.set(catalog.candidates,details);
  }
  const row=details&&offer.sourceId?indexCatalog(details,o=>[o.sourceId],indexes?.api).get(offer.sourceId):null;
  return {source:'api',at,checkedAt:newestIsScheduler?schedulerChecked:checkedAt,row,
    disconnected:newestIsScheduler?(scheduled.outcome||scheduled.status)!=='success':['missing','authentication','error'].includes(conn.status)};
}

function webObservation(offer,provider,indexes){
  const result=provider.publicScan;
  const at=stamp(result?.lastSyncedAt);
  const keys=[offer.productUrl,offer.url,offer.purchaseUrl].map(value=>canonicalOfferUrl(value,provider.url)).filter(Boolean);
  if(!keys.length)return {source:null};
  const index=indexCatalog(result?.observations||[],o=>[o.url,o.purchaseUrl],indexes?.web);
  const matches=new Set(keys.filter(key=>index.has(key)).map(key=>index.get(key)));
  return {source:result?'web':null,at,checkedAt:stamp(result?.checkedAt),row:matches.size===1?[...matches][0]:null,
    disconnected:result?.status==='manual'&&result.lastError==='network'};
}

export function offerAvailability(offer,provider,connection=provider?.apiConnection,now=new Date(),indexes){
  const empty={status:'pending',checkedAt:null,lastObservedAt:null,stock:null,price:null,currency:null,source:null};
  if(!offer||offer.archived||!provider||provider.archived)return empty;
  const observation=connection&&offer.sourceId?apiObservation(offer,provider,connection,indexes):webObservation(offer,provider,indexes);
  const state=observedStatus(observation.row);
  const difference=now.getTime()-Date.parse(observation.at);
  const fresh=Number.isFinite(difference)&&difference>=0&&difference<=OFFER_FRESHNESS_MS;
  return {
    status:observation.disconnected?'disconnected':state==='pending'?'pending':fresh?state:'stale',
    checkedAt:observation.checkedAt||null,lastObservedAt:observation.row&&observation.at||null,
    stock:observation.row?.stock??null,price:observation.row?.currency?observation.row?.price??null:null,
    currency:observation.row?.currency??null,source:observation.source||null
  };
}

export function projectOfferAvailability(offers,providers,publicProviders,now=new Date()){
  const base=new Map(providers.map(p=>[p.id,p])),shown=new Map(publicProviders.map(p=>[p.id,p]));
  const indexes={api:new WeakMap(),web:new WeakMap(),legacy:new WeakMap()};
  return offers.map(o=>({...o,availability:offerAvailability(o,base.get(o.providerId),shown.get(o.providerId)?.apiConnection,now,indexes)}));
}
