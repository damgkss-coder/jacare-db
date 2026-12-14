import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createGenericApiClient } from './generic-api.mjs';
import { openIntegrationSecret } from './integration-secrets.mjs';
import { catalogObservations } from './offer-availability.mjs';
import { createCanbosoClient } from './canboso.mjs';
import { catalogError,integrationFor } from './provider-connection.mjs';

// Scheduled refresh is deliberately limited to pre-linked, previously verified pilot suppliers.
const PILOT_NAMES=['Zoom Store','Optimus Prime Shop'];
const normalizeName=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').toLowerCase():'';
export const CATALOG_INTERVAL_MS=30*60*1000;
const MIN_REFRESH_GAP_MS=20*60*1000;
const INVALID_RESPONSE='invalid_response';
const activeOffers=(state,providerId)=>state.offers.filter(o=>o.providerId===providerId&&!o.archived&&typeof o.sourceId==='string'&&o.sourceId);
const parseStamp=stamp=>typeof stamp==='string'?Date.parse(stamp):NaN;

function planFor(state,name){
  const providers=state.providers.filter(p=>!p.archived&&normalizeName(p.name)===normalizeName(name));
  if(providers.length!==1)return null;
  const provider=providers[0],conn=provider.apiConnection,integrations=state.settings?.integrations?.providers;
  if(conn?.kind!=='generic'||typeof conn.id!=='string'||!Object.hasOwn(integrations||{},conn.id))return null;
  const settings=integrations[conn.id];
  if(settings.id!==conn.id||!settings.secret||!settings.updatedAt||conn.version!==settings.updatedAt||
    normalizeName(settings.name)!==normalizeName(name)||!Number.isFinite(parseStamp(conn.lastSyncedAt))||
    !settings.productPath||settings.productPath===settings.balancePath||!activeOffers(state,provider.id).length)return null;
  return {provider,settings};
}

function broadPlan(state,provider,config){
  const conn=provider.apiConnection, integrations=state.settings?.integrations;
  if(!conn||!['generic','canboso'].includes(conn.kind))return {skip:'manual_or_feed_required'};
  if(typeof conn.id!=='string'||!conn.id||!Number.isFinite(parseStamp(conn.lastSyncedAt)))return {skip:'not_verified'};
  const linked=integrationFor(integrations,config,conn);
  if(!linked.secret)return {skip:'credential_missing'};
  if(!linked.version||conn.version!==linked.version)return {skip:'credential_needs_verification'};
  if(conn.kind==='canboso'){
    if(conn.id!=='canboso')return {skip:'not_verified'};
    return {provider,settings:{id:conn.id,updatedAt:linked.version,secret:linked.secret,fallback:linked.fallback===true,kind:'canboso'}};
  }
  const configById=integrations?.providers;
  const settings=Object.hasOwn(configById||{},conn.id)?configById[conn.id]:null;
  if(!settings||settings.id!==conn.id||!settings.productPath||settings.productPath===settings.balancePath)return {skip:'not_verified'};
  return {provider,settings};
}

function sameLink(schedule,settings){
  return schedule?.integrationId===settings.id&&schedule.version===settings.updatedAt;
}

function safeStatus(name,status,stats={}){
  return {provider:name,status,...stats};
}

async function readProvider(settings,config){
  try{
    const apiKey=settings.fallback?settings.secret:openIntegrationSecret(settings.secret,config.secret);
    const client=settings.kind==='canboso'
      ?createCanbosoClient({apiKey,baseUrl:config.canbosoBaseUrl,fetcher:config.catalogSyncFetch})
      :createGenericApiClient({settings,apiKey,fetcher:config.catalogSyncFetch,resolver:config.integrationResolver});
    // Only GET the previously verified product endpoint. No balance, checkout or order requests.
    const rows=await client.products();
    if(!rows.length)return {error:INVALID_RESPONSE};
    return {rows:catalogObservations(rows,'api'),candidates:rows};
  }catch(error){
    return {error:catalogError(error)};
  }
}

function summarize(statuses,all){
  const healthy=statuses.filter(x=>['success','duplicate'].includes(x.status)).length;
  const attempted=statuses.filter(x=>!['manual_or_feed_required','not_verified','credential_missing','credential_needs_verification'].includes(x.status)).length;
  return {ok:all?healthy>0:healthy===statuses.length,providers:statuses,
    ...(all?{coverage:{total:statuses.length,attempted,healthy}}:{})};
}
function privateCandidate(row,obs){
  const trim=(v,n)=>typeof v==='string'?v.slice(0,n):'';
  return {sourceId:obs.sourceId, product:trim(row.product,150),variant:trim(row.variant,150),
    stock:obs.stock===null?'':String(obs.stock),explicitAvailability:obs.explicitAvailability,
    price:obs.price??'',currency:obs.currency??'',duration:Number.isSafeInteger(row.duration)?row.duration:null,
    unit:['dias','meses','unico','pendiente'].includes(row.unit)?row.unit:'pendiente',guarantee:trim(row.guarantee,150),description:trim(row.description,500)};
}

export async function runCatalogScheduler(store,config,{manual=false}={}){
  const clock=config.catalogSyncNow||(()=>new Date());
  const started=clock(),runId=randomUUID(),ms=started.getTime(),at=started.toISOString();
  const slot=Math.floor(ms/CATALOG_INTERVAL_MS),all=config.catalogSyncAllProviders===true;
  const reservation=await store.change('catalog:scheduler-reserve',null,state=>{
    const reserved=[],statuses=[];
    const targets=all?state.providers.filter(p=>p&&!p.archived).map(p=>({name:p.name,provider:p})):PILOT_NAMES.map(name=>({name}));
    for(const {name,provider:target} of targets){
      const plan=all?broadPlan(state,target,config):planFor(state,name);
      if(!plan||plan.skip){statuses.push(safeStatus(name,plan?.skip||'not_ready'));continue;}
      const {provider,settings}=plan,previous=provider.catalogSchedule;
      // Durable claim committed before network I/O. The workspace row lock serializes competing claims.
      const priorTime=parseStamp(previous?.lastAttemptAt);
      if((!manual&&previous?.slot===slot)||(Number.isFinite(priorTime)&&
         ms-priorTime<(manual&&previous?.status!=='running'?5*60*1000:MIN_REFRESH_GAP_MS))){
        statuses.push(safeStatus(name,'duplicate'));continue;
      }
      provider.catalogSchedule={...(sameLink(previous,settings)?previous:{}),integrationId:settings.id,
        version:settings.updatedAt,runId,slot,lastAttemptAt:at,status:'running'};
      reserved.push({name,providerId:provider.id,settings});
    }
    return {duplicate:reserved.length===0,reserved,statuses};
  });
  if(!reservation.reserved.length)return summarize(reservation.statuses,all);
  // Bounded concurrency so one failing supplier never blocks a request to the others.
  const reads=[];
  for(let offset=0;offset<reservation.reserved.length;offset+=6)
    reads.push(...await Promise.all(reservation.reserved.slice(offset,offset+6).map(async job=>({...job,response:await readProvider(job.settings,config)}))));
  return store.change('catalog:scheduler-finish',null,state=>{
    const results=[...reservation.statuses];
    const checkedAt=clock().toISOString();
    let committed=false;
    for(const job of reads){
      const target=all?state.providers.find(p=>p.id===job.providerId&&!p.archived):null;
      const plan=all?(target?broadPlan(state,target,config):null):planFor(state,job.name),schedule=plan?.provider?.catalogSchedule;
      if(!plan?.provider||plan.provider.id!==job.providerId||schedule?.runId!==runId||!sameLink(schedule,job.settings)||
        !isDeepStrictEqual(plan.settings,job.settings)){
        results.push(safeStatus(job.name,'configuration_changed'));continue;
      }
      const counts=new Map();
      for(const offer of activeOffers(state,job.providerId))counts.set(offer.sourceId,(counts.get(offer.sourceId)||0)+1);
      const indexed=new Map();
      for(const row of job.response.rows||[]){
        if(all?(counts.get(row.sourceId)||0)>1:counts.get(row.sourceId)!==1)continue;
        indexed.set(row.sourceId,indexed.has(row.sourceId)?null:row);
      }
      const observations=[...indexed.values()].filter(Boolean);
      const matched=observations.filter(o=>counts.get(o.sourceId)===1).length;
      committed=true;
      if(job.response.error||!observations.length){
        // Preserve last successful snapshot (including valid zero and timestamp) on any failed/empty read.
        schedule.status=job.response.error||INVALID_RESPONSE;
        schedule.outcome=schedule.status;
        schedule.checkedAt=checkedAt;
        results.push(safeStatus(job.name,schedule.status));continue;
      }
      Object.assign(schedule,{status:'success',outcome:'success',checkedAt,lastSyncedAt:checkedAt,observations});
      if(all){
        const byId=new Map(observations.map(o=>[o.sourceId,o]));
        const candidates=job.response.candidates.filter(c=>byId.has(c.sourceId)).map(c=>privateCandidate(c,byId.get(c.sourceId)));
        // Only the administrative view uses this catalog; original offers and public inventory stay untouched.
        schedule.candidates=candidates;
        schedule.productCount=observations.length;
        schedule.withQuantity=observations.filter(o=>o.stock!==null).length;
      }
      results.push(safeStatus(job.name,'success',{matched,withQuantity:observations.filter(o=>o.stock!==null).length,
        ...(all?{products:observations.length}:{})}));
    }
    return {duplicate:!committed,...summarize(results,all)};
  });
}
