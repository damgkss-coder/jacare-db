import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createGenericApiClient } from './generic-api.mjs';
import { openIntegrationSecret } from './integration-secrets.mjs';
import { catalogObservations } from './offer-availability.mjs';
import { catalogError } from './provider-connection.mjs';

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

function sameLink(schedule,settings){
  return schedule?.integrationId===settings.id&&schedule.version===settings.updatedAt;
}

function safeStatus(name,status,stats={}){
  return {provider:name,status,...stats};
}

async function readProvider(settings,config){
  try{
    const apiKey=openIntegrationSecret(settings.secret,config.secret);
    const client=createGenericApiClient({settings,apiKey,fetcher:config.catalogSyncFetch,resolver:config.integrationResolver});
    // Only GET the previously verified product endpoint. No balance, checkout or order requests.
    const rows=await client.products();
    if(!rows.length)return {error:INVALID_RESPONSE};
    return {rows:catalogObservations(rows,'api')};
  }catch(error){
    return {error:catalogError(error)};
  }
}

export async function runCatalogScheduler(store,config){
  const clock=config.catalogSyncNow||(()=>new Date());
  const started=clock(),runId=randomUUID(),ms=started.getTime(),at=started.toISOString();
  const slot=Math.floor(ms/CATALOG_INTERVAL_MS);
  const reservation=await store.change('catalog:scheduler-reserve',null,state=>{
    const reserved=[],statuses=[];
    for(const name of PILOT_NAMES){
      const plan=planFor(state,name);
      if(!plan){statuses.push(safeStatus(name,'not_ready'));continue;}
      const {provider,settings}=plan,previous=provider.catalogSchedule;
      // Durable claim committed before network I/O. The workspace row lock serializes competing claims.
      const priorTime=parseStamp(previous?.lastAttemptAt);
      if(previous?.slot===slot||(Number.isFinite(priorTime)&&ms-priorTime<MIN_REFRESH_GAP_MS)){
        statuses.push(safeStatus(name,'duplicate'));continue;
      }
      provider.catalogSchedule={...(sameLink(previous,settings)?previous:{}),integrationId:settings.id,
        version:settings.updatedAt,runId,slot,lastAttemptAt:at,status:'running'};
      reserved.push({name,providerId:provider.id,settings});
    }
    return {duplicate:reserved.length===0,reserved,statuses};
  });
  if(!reservation.reserved.length)return {ok:reservation.statuses.every(x=>x.status==='duplicate'),providers:reservation.statuses};
  const reads=await Promise.all(reservation.reserved.map(async job=>({...job,response:await readProvider(job.settings,config)})));
  return store.change('catalog:scheduler-finish',null,state=>{
    const results=[...reservation.statuses];
    const checkedAt=clock().toISOString();
    let committed=false;
    for(const job of reads){
      const plan=planFor(state,job.name),schedule=plan?.provider.catalogSchedule;
      if(!plan||plan.provider.id!==job.providerId||schedule?.runId!==runId||!sameLink(schedule,job.settings)||
        !isDeepStrictEqual(plan.settings,job.settings)){
        results.push(safeStatus(job.name,'configuration_changed'));continue;
      }
      const counts=new Map();
      for(const offer of activeOffers(state,job.providerId))counts.set(offer.sourceId,(counts.get(offer.sourceId)||0)+1);
      const indexed=new Map();
      for(const row of job.response.rows||[]){
        if(counts.get(row.sourceId)!==1)continue;
        indexed.set(row.sourceId,indexed.has(row.sourceId)?null:row);
      }
      const observations=[...indexed.values()].filter(Boolean);
      committed=true;
      if(job.response.error||!observations.length){
        // Preserve last successful snapshot (including valid zero and timestamp) on any failed/empty read.
        schedule.status=job.response.error||INVALID_RESPONSE;
        schedule.outcome=schedule.status;
        schedule.checkedAt=checkedAt;
        results.push(safeStatus(job.name,schedule.status));continue;
      }
      Object.assign(schedule,{status:'success',outcome:'success',checkedAt,lastSyncedAt:checkedAt,observations});
      results.push(safeStatus(job.name,'success',{matched:observations.length,withQuantity:observations.filter(o=>o.stock!==null).length}));
    }
    return {duplicate:!committed,ok:results.every(x=>['success','duplicate'].includes(x.status)),providers:results};
  });
}
