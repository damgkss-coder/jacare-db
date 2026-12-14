import { createHmac } from 'node:crypto';
import { catalogObservations, observedStatus } from './offer-availability.mjs';
// Metadatos separados de credenciales, saldos y existencias propias.
export function integrationFor(integrations,config,link){
  if(link.kind==='canboso'){
    const saved=integrations?.canboso;
    return saved?.secret?{name:'Canboso',version:saved.updatedAt||null,secret:saved.secret}
      :{name:'Canboso',version:config.canbosoApiKey?'render:'+createHmac('sha256',config.secret).update(config.canbosoApiKey).digest('hex'):null,secret:config.canbosoApiKey,fallback:true};
  }
  const saved=Object.hasOwn(integrations?.providers||{},link.id)?integrations.providers[link.id]:null;
  return {name:saved?.name||'API',version:saved?.updatedAt||null,secret:saved?.secret};
}

const ERROR_KINDS=['authentication','network','invalid_response','rate_limited'];
export function catalogError(err){
  if(err?.status===429)return 'rate_limited';
  if([401,403].includes(err?.status)||[401,403].includes(err?.statusCode)||/^.*\bHTTP (401|403)\b/.test(String(err?.message||'')))return 'authentication';
  if(err instanceof TypeError||['AbortError','TimeoutError'].includes(err?.name)||Number(err?.status)>=500||/\bHTTP 5\d\d\b/.test(String(err?.message||'')))return 'network';
  return 'invalid_response';
}

/** Accept known scalar fields; never persist or expose an upstream wallet payload. */
export function providerBalance(value){
  const raw=typeof value==='object'&&value!==null?value.balance??value.amount:value;
  const amount=typeof raw==='number'||typeof raw==='string'?String(raw).trim():'';
  if(!/^-?\d{1,12}(?:\.\d{1,6})?$/.test(amount))return null;
  const c=value?.currency??value?.walletCurrency??value?.currencyCode;
  const currency=typeof c==='string'&&['USD','USDT','BOB','CREDIT','NGN'].includes(c.toUpperCase())?c.toUpperCase():null;
  return {amount,currency};
}

export function recordCatalog(provider,link,version,result,now=new Date()){
  const previous=provider.apiConnection;
  const same=previous?.kind===link.kind&&previous.id===link.id;
  const sameCredential=same&&previous.version===version;
  const checkedAt=now.toISOString();
  if(result.error){
    // Una prueba fallida nunca reemplaza el enlace ni los datos existentes.
    const lastError=ERROR_KINDS.includes(result.error)?result.error:'invalid_response';
    if(same||!previous)provider.apiConnection={...(same?previous:link),version,status:'error',checkedAt,lastError,
      balance:sameCredential?previous.balance||null:null,balanceCheckedAt:sameCredential?previous.balanceCheckedAt||null:null,
      authStatus:lastError==='authentication'?'rejected':'pending'};
    return;
  }
  const {candidates,message,partial}=result;
  const observations=catalogObservations(candidates,'api');
  const uniqueCount=new Map();
  for(const row of observations)uniqueCount.set(row.sourceId,uniqueCount.has(row.sourceId)?null:row);
  const balance=providerBalance(result.balance);
  provider.apiConnection={...link,version,status:partial?'partial':'connected',checkedAt,lastSyncedAt:checkedAt,
    authStatus:'verified',lastError:null,productCount:candidates.length,
    availableProductCount:[...uniqueCount.values()].filter(row=>observedStatus(row)==='available').length,
    balance:balance||(sameCredential?previous.balance:null),balanceCheckedAt:balance?checkedAt:sameCredential?previous.balanceCheckedAt||null:null};
  provider.apiObservation={...link,checkedAt,observations};
  provider.scan={source:'api',status:'import',checkedAt,message,candidates};
}

export function recordPublicCatalog(provider,result){
  const old=provider.publicScan;
  if(result.status==='public'){
    provider.publicScan={status:'public',checkedAt:result.checkedAt,lastSyncedAt:result.checkedAt,lastError:null,
      observations:catalogObservations(result.candidates,'web')};
  }else{
    const lastError=ERROR_KINDS.includes(result.lastError)?result.lastError:
      /tiempo de espera|TLS|conexión|respondió 5\d\d/i.test(result.message||'')?'network':null;
    provider.publicScan={status:result.status,checkedAt:result.checkedAt,lastSyncedAt:old?.lastSyncedAt||null,
      lastError,observations:old?.observations||[]};
  }
  if(provider.scan?.source!=='api'&&(!provider.scan?.candidates?.length||result.status==='public'))provider.scan=result;
}

export function publicConnections(providers,integrations,config,admin){
  return providers.map(({apiConnection,publicScan,apiObservation,catalogSchedule,browserCatalog,...provider})=>{
    if(!admin)return provider;
    if(browserCatalog)provider.browserCatalog=browserCatalog;
    const visibleScan=publicScan?{status:publicScan.status,checkedAt:publicScan.checkedAt,lastSyncedAt:publicScan.lastSyncedAt||null,lastError:publicScan.lastError||null}:undefined;
    if(!apiConnection)return {...provider,publicScan:visibleScan};
    const {id,kind,version,status,checkedAt,lastSyncedAt,productCount,availableProductCount,lastError,authStatus,balance,balanceCheckedAt}=apiConnection;
    const current=integrationFor(integrations,config,{id,kind});
    const currentStatus=!current.secret?'missing':current.version!==version?'authentication':status;
    const validMetadata=currentStatus===status;
    const scheduler=catalogSchedule?.integrationId===id&&catalogSchedule?.version===version&&current.version===version&&current.secret
      ?{status:catalogSchedule.status,lastAttemptAt:catalogSchedule.lastAttemptAt,checkedAt:catalogSchedule.checkedAt||null,
        lastSyncedAt:catalogSchedule.lastSyncedAt||null,productCount:catalogSchedule.productCount??null,withQuantity:catalogSchedule.withQuantity??null}:null;
    const newest=scheduler?.lastSyncedAt&&Array.isArray(catalogSchedule?.candidates)&&
      Date.parse(scheduler.lastSyncedAt)>Date.parse(provider.scan?.checkedAt||'1970-01-01');
    const catalog=newest?{scan:{source:'api',status:'import',checkedAt:scheduler.lastSyncedAt,
      message:'Lectura automática de catálogo y costos mayoristas. No cambia inventario ni precios públicos.',
      candidates:catalogSchedule.candidates}}:{};
    return {...provider,...catalog,publicScan:visibleScan,apiConnection:{id,kind,name:current.name,status:currentStatus,checkedAt,lastSyncedAt,productCount,
      scheduler,authStatus:currentStatus==='missing'?'missing':!validMetadata?'pending':authStatus||(['connected','partial'].includes(status)?'verified':'pending'),
      lastError:validMetadata&&ERROR_KINDS.includes(lastError)?lastError:null,
      availableProductCount:Number.isSafeInteger(availableProductCount)?availableProductCount:null,
      balance:validMetadata&&balance?providerBalance(balance):null,balanceCheckedAt:validMetadata?balanceCheckedAt||null:null}};
  });
}
