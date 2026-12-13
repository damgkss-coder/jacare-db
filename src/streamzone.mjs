import {createHmac,timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {createGenericApiClient,validateGenericConfig} from './generic-api.mjs';
import {sealIntegrationSecret,openIntegrationSecret} from './integration-secrets.mjs';
import {catalogError,recordCatalog} from './provider-connection.mjs';

export const STREAMZONE_ID='streamzone-read';
export const STREAMZONE_ROUTE='/api/webhooks/streamzone/';
const link={id:STREAMZONE_ID,kind:'generic'};
const settings=validateGenericConfig({
  name:'StreamZone',baseUrl:'https://streamzone.app',authMode:'bearer',productPath:'/api/v1/catalog',
  productsPath:'products',mapId:'id',mapName:'name',mapPrice:'priceUSD',currencyMode:'USD',
  mapStock:'stockAvailable',mapAvailable:'inStock',mapDurationDays:'durationDays',
});
const row=s=>s.settings?.integrations?.providers?.[STREAMZONE_ID];
const provider=s=>{
  const providers=s.providers.filter(p=>!p.archived&&p.name.trim().toLowerCase()==='streamzone');
  return providers.length===1?providers[0]:null;
};
const matched=s=>{
  const p=provider(s),x=row(s);
  return p&&x?.secret&&p.apiConnection?.kind===link.kind&&p.apiConnection?.id===link.id&&p.apiConnection?.version===x.updatedAt;
};
const immutableOptions=(config,apiKey)=>({
  settings,apiKey,fetcher:config.streamZoneFetch,resolver:config.integrationResolver,
});
function token(secret){
  return createHmac('sha256',secret).update('jacare:webhook:streamzone:catalog:v1').digest('base64url');
}
export function streamzoneWebhookUrl(config){return config.origin+STREAMZONE_ROUTE+token(config.secret);}
export function checkStreamzoneWebhook(path,config){
  const incoming=path.slice(STREAMZONE_ROUTE.length);
  return /^[A-Za-z0-9_-]{43}$/.test(incoming)&&timingSafeEqual(Buffer.from(incoming),Buffer.from(token(config.secret)));
}
const message='Catálogo de StreamZone consultado en USD. Precios y stock externos; no se realizaron compras.';
async function catalog(config,apiKey){
  const candidates=(await createGenericApiClient(immutableOptions(config,apiKey)).products()).filter(r=>r.sourceId);
  if(!candidates.length)throw Error('StreamZone no devolvió productos con un ID válido.');
  return candidates;
}

// Read-only pilot: reuse the encrypted credential and fixed GET endpoint.
// Return only counts, without changing the last catalog, orders or stock.
export async function probeStreamzoneCatalog(store,config){
  const state=await store.read();
  if(!matched(state))return {ok:false,providers:[{provider:'StreamZone',status:'not_ready'}]};
  let result;
  try{
    const candidates=await catalog(config,openIntegrationSecret(row(state).secret,config.secret));
    const counts=new Map();
    for(const item of candidates)counts.set(item.sourceId,(counts.get(item.sourceId)||0)+1);
    const distinct=candidates.filter(item=>counts.get(item.sourceId)===1);
    result={provider:'StreamZone',status:distinct.length?'success':'invalid_response',products:distinct.length,
      withQuantity:distinct.filter(c=>typeof c.stock==='string'&&/^\d+$/.test(c.stock)).length};
  }catch(error){
    result={provider:'StreamZone',status:catalogError(error)};
  }
  return {ok:result.status==='success',providers:[result]};
}
export async function connectStreamzone(store,config,apiKey,actor){
  const key=String(apiKey??'').trim();
  if(!/^sz_live_[A-Za-z0-9_-]{24,190}$/.test(key))throw Error('Introduce la clave completa de StreamZone, no el prefijo.');
  const s=await store.read(), current=provider(s), prior=row(s);
  if(!current)throw Error('Debe existir exactamente un distribuidor activo llamado StreamZone.');
  if(current.apiConnection&&(current.apiConnection.kind!==link.kind||current.apiConnection.id!==link.id))
    throw Error('StreamZone ya tiene otra integración vinculada.');
  const candidates=await catalog(config,key);
  const sealed=sealIntegrationSecret(key,config.secret);
  const updatedAt=new Date().toISOString();
  return store.change('streamzone:connect',null,state=>{
    const p=provider(state);
    if(p?.id!==current.id||!isDeepStrictEqual(row(state),prior)||!isDeepStrictEqual(p.apiConnection,current.apiConnection))
      throw Error('La configuración cambió durante la consulta. Volvé a intentarlo.');
    state.settings.integrations??={};
    state.settings.integrations.providers??={};
    state.settings.integrations.providers[STREAMZONE_ID]={...settings,id:STREAMZONE_ID,secret:sealed,updatedAt,createdAt:prior?.createdAt||updatedAt};
    recordCatalog(p,link,updatedAt,{candidates,message});
    return {ok:true,count:candidates.length};
  },actor);
}
export function createStreamzoneRefresh(store,config){
  let timer=null,running=false,dirty=false,lastStarted=0;
  const queue=()=>{
    dirty=true;
    if(timer||running)return;
    timer=setTimeout(async()=>{
      timer=null;running=true;dirty=false;lastStarted=Date.now();
      try{
        const s=await store.read(), saved=row(s), p=provider(s);
        if(!matched(s))return;
        // No field from a webhook is used to set price, stock, wallet or orders.
        const candidates=await catalog(config,openIntegrationSecret(saved.secret,config.secret));
        await store.change('streamzone:webhook-refresh',null,state=>{
          const active=provider(state);
          if(active?.id!==p.id||!matched(state)||!isDeepStrictEqual(row(state),saved))return;
          recordCatalog(active,link,saved.updatedAt,{candidates,message});
        });
      }catch{/* Keep the last verified catalogue on failed reads. */}
      finally{running=false;if(dirty)queue();}
    },Math.max(config.streamZoneDebounceMs??750, lastStarted+(config.streamZoneCooldownMs??30000)-Date.now()));
    timer.unref();
  };
  return {
    queue,
    status:s=>({connected:!!matched(s),lastSyncedAt:matched(s)?provider(s).apiConnection.lastSyncedAt:null}),
  };
}
