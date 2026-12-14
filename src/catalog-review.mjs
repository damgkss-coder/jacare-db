import { observedStatus, OFFER_FRESHNESS_MS } from './offer-availability.mjs';

export const CATALOG_WORKFLOW='https://github.com/damgkss-coder/jacare-db/actions/workflows/catalog-sync.yml';
const dispatchUrl='https://api.github.com/repos/damgkss-coder/jacare-db/actions/workflows/catalog-sync.yml/dispatches';
const REVIEW_GAP=5*60_000;
const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:null;
const isFresh=(v,now)=>stamp(v)&&now-Date.parse(v)>=-60_000&&now-Date.parse(v)<=OFFER_FRESHNESS_MS;
const count=v=>/^\d{1,10}$/.test(String(v??''))&&Number(v)<=1e9?Number(v):null;
const price=v=>/^\d{1,9}(?:\.\d{1,6})?$/.test(String(v??''))&&Number(v)>0?String(v):null;
const text=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const readableTerm=v=>{const s=text(v,150);return /^(?:por confirmar|pendiente|no informado)$/i.test(s)?'':s;};
export const catalogDispatchEnabled=config=>typeof config.catalogDispatchToken==='string'&&/^github_pat_[A-Za-z0-9_]{20,300}$/.test(config.catalogDispatchToken);
export function nextCatalogReview(now=Date.now()){
  const hour=Math.floor(now/3600000)*3600000, next=hour+11*60000;
  return new Date(next>now?next:next+3600000).toISOString();
}
export function catalogReview(providers,dispatch,config,now=Date.now()){
  let latest='';
  const sources=providers.filter(p=>!p.archived).map(p=>{
    const api=p.apiConnection?.scheduler, web=p.browserCatalog, scan=p.scan;
    const apiTime=stamp(api?.lastSyncedAt), webTime=stamp(web?.checkedAt);
    const apiRows=apiTime&&scan?.source==='api'&&scan.checkedAt===apiTime&&Array.isArray(scan.candidates)?scan.candidates:[];
    const webOk=['success','partial'].includes(web?.status);
    const rows=[
      ...apiRows.slice(0,500).map(c=>({source:'API',product:text(c.product,150),variant:text(c.variant,150),
        price:price(c.price),currency:text(c.currency,12),stock:observedStatus(c)==='pending'?null:count(c.stock),availability:observedStatus(c),
        checkedAt:apiTime,fresh:!!(api.status==='success'&&isFresh(apiTime,now)),
        duration:Number.isSafeInteger(c.duration)&&c.duration>0&&['meses','dias'].includes(c.unit)?c.duration:null,
        unit:c.unit,terms:readableTerm(c.guarantee),description:text(c.description,500)})),
      ...(web?.rows||[]).slice(0,250).map(c=>({source:'Web',product:text(c.variant,150),variant:text(c.seller,150),
        price:price(c.price),currency:text(c.priceSymbol,12),stock:count(c.stock),availability:c.availability,
        checkedAt:stamp(c.lastSeenAt)||webTime,fresh:!!(webOk&&!c.stale&&isFresh(c.lastSeenAt||webTime,now)),terms:readableTerm(c.delivery)}))
    ].filter(r=>r.product);
    for(const r of rows)if(r.checkedAt>latest)latest=r.checkedAt;
    return {id:p.id,name:p.name,rows,status:rows.some(r=>r.fresh)?'recent':rows.length?'historical':
      p.apiConnection?'api_pending':web?.status==='needs_access'?'needs_access':web?.status==='read_error'?'read_error':'no_source',
      partial:web?.status==='partial'};
  });
  const lastRequest=stamp(dispatch?.at), lastAttempt=Date.parse(lastRequest), remaining=REVIEW_GAP-(now-lastAttempt);
  return {nextReviewAt:nextCatalogReview(now),latest:latest||null,providers:sources,
    workflow:CATALOG_WORKFLOW,dispatchEnabled:catalogDispatchEnabled(config),
    lastRequest:lastRequest?{at:lastRequest,status:dispatch.status,runId:dispatch.runId||null}:null,
    retryAfterMs:remaining>0?Math.min(remaining,REVIEW_GAP):0};
}

export async function requestCatalogReview(store,config,actor){
  if(!catalogDispatchEnabled(config))return {status:503,body:{error:'El botón de Central todavía no está conectado a GitHub. Puedes iniciar la revisión allí.'}};
  const clock=config.catalogDispatchNow||Date.now;
  const now=clock(),at=new Date(now).toISOString();
  const reserved=await store.change('catalog:dispatch',null,state=>{
    const prior=Date.parse(state.catalogDispatch?.at);
    if(Number.isFinite(prior)&&now-prior<REVIEW_GAP)throw Object.assign(Error('Ya hay una solicitud reciente. Espera cinco minutos antes de repetirla.'),{catalogCooldown:true});
    state.catalogDispatch={at,status:'requesting'};
    return true;
  },actor).catch(error=>{if(error.catalogCooldown)return false;throw error;});
  if(!reserved)return {status:429,body:{error:'Ya hay una solicitud reciente. Espera cinco minutos antes de repetirla.'}};
  let status='uncertain',runId=null,error='No se pudo confirmar si GitHub recibió la solicitud. Revisa las ejecuciones antes de repetirla.';
  try{
    const response=await (config.catalogDispatchFetch||fetch)(dispatchUrl,{method:'POST',redirect:'error',
      signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+config.catalogDispatchToken,accept:'application/vnd.github+json',
        'x-github-api-version':'2026-03-10','content-type':'application/json'},body:JSON.stringify({ref:'main'})});
    if([200,204].includes(response.status)){
      status='queued';
      if(response.status===200){const data=await response.json().catch(()=>null);if(Number.isSafeInteger(data?.workflow_run_id)&&data.workflow_run_id>0)runId=data.workflow_run_id;}
    }else if(response.status<500){
      status='rejected';error='GitHub rechazó la revisión. Verifica el acceso del botón al flujo de catálogo.';
    }
  }catch{}
  await store.change('catalog:dispatch-result',null,state=>{
    if(state.catalogDispatch?.at===at)state.catalogDispatch={at,status,runId};
  },actor);
  return status==='queued'?{status:202,body:{ok:true,status,runId}}:{status:503,body:{error}};
}
