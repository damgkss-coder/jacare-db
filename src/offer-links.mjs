import {telegramLink} from './telegram-provenance.mjs';
import {request} from 'node:https';
import {lookup} from 'node:dns/promises';
const own=(o,k)=>Object.hasOwn(o,k);
export const PUBLIC_OFFER_HOSTS = new Set(['cuentasbo.com','www.cuentasbo.com','www.aflixamarketplace.com','aflixamarketplace.com','gudfy.com','streamingtecno.com','www.discountzar.com','premium-latam-31.marketflixmedia.com','frenchstorebo.com','www.boliviastreams.com','provstreaming.vendraly.com','tiendastream.com']);
const sensitive=/^(authorization|token|api.?key|password|secret|session|access.?key|signature|sig|nonce|code|key|[a-z]*_token|x-amz-.+)$/i;
export function offerUrl(value){
  if(value==null||value==='')return '';
  if(typeof value!=='string'||value.length>1500)throw Error('El enlace de la oferta no es válido.');
  let u;try{u=new URL(value);}catch{throw Error('El enlace de la oferta no es válido.');}
  if(u.protocol!=='https:'||u.username||u.password||[...u.searchParams.keys()].some(k=>sensitive.test(k)))throw Error('Usa enlaces HTTPS sin credenciales ni parámetros privados.');
  return u.href;
}
const safe=value=>{try{return offerUrl(value);}catch{return '';}};
function mainUrl(value){const u=new URL(value);u.hash='';u.search='';return (u.origin+u.pathname).replace(/\/$/,'');}
export function productLink(value,providerUrl){
  const clean=safe(value);if(!clean)return '';
  if(safe(providerUrl)&&mainUrl(clean)===mainUrl(providerUrl))return '';
  const u=new URL(clean),path=u.pathname.replace(/\/+$/,'')||'/';
  if(u.hostname==='t.me'||u.hostname==='telegram.me'||u.hostname==='web.telegram.org')return '';
  if(/^\/marketplace\/p\/[^/]+$/i.test(path))return clean;
  if(/^\/(?:$|shop(?:\/page\/\d+)?$|tienda(?:\.html)?$|app(?:\.html)?$|index\.html$|marketplace(?:\/|$)|category(?:\/|$)|categoria(?:\/|$)|login(?:\/|$)|sign[-_]?in(?:\/|$)|catalog(?:o)?(?:\/page\/\d+)?$|cart(?:\/|$)|checkout(?:\/|$)|ajustes(?:\/|$))/i.test(path))return '';
  return clean;
}
export function linkView(offer,providerUrl){
  const sourceUrl=safe(offer.url),purchaseUrl=safe(offer.purchaseUrl);
  const productUrl=productLink(purchaseUrl,providerUrl)||productLink(sourceUrl,providerUrl);
  const tgPurchase=telegramLink(purchaseUrl), tgSource=telegramLink(sourceUrl);
  const telegram=(tgPurchase?.kind==='product'||tgPurchase?.kind==='post'?tgPurchase:null)||tgSource;
  const effectiveUrl=productUrl||telegram?.url||sourceUrl||safe(providerUrl);
  const saved=productUrl&&offer.linkCheck?.url===productUrl?offer.linkCheck:null;
  const u=productUrl?new URL(productUrl):null;
  const canCheck=Boolean(u&&PUBLIC_OFFER_HOSTS.has(u.hostname)&&!u.search&&!u.hash&&!u.port);
  return {sourceUrl,purchaseUrl,productUrl,effectiveUrl,...(telegram?{telegram}:{}),status:saved?.status||(canCheck?'unverified':effectiveUrl?'review':'missing'),checkedAt:saved?.checkedAt||null,canCheck};
}
export function mergeOfferLinks(existing,raw,providerUrl,{imported=false}={}){
  const prev=existing||{};
  let url=safe(prev.url),purchaseUrl=safe(prev.purchaseUrl);
  if(own(raw,'url')){
    const newUrl=imported?safe(raw.url):offerUrl(raw.url);
    const prior=productLink(url,providerUrl),incoming=productLink(newUrl,providerUrl);
    const priorPost=telegramLink(url)?.kind==='post';
    if(newUrl&&(!imported||!priorPost||telegramLink(newUrl)?.kind==='post')&&(!prior||incoming&&(!imported||incoming===prior)))url=newUrl;
    else if(!imported&&!newUrl)url='';
  }
  if(own(raw,'purchaseUrl')){
    const newUrl=imported?safe(raw.purchaseUrl):offerUrl(raw.purchaseUrl);
    const tg=telegramLink(newUrl);
    const direct=productLink(newUrl,providerUrl)||(!imported&&tg?.kind==='product'?tg.url:'');
    if(newUrl&&!direct&&!imported&&newUrl!==safe(prev.purchaseUrl))throw Error('El enlace de compra debe abrir un producto, no la página general del proveedor.');
    if(direct&&(!imported||!(productLink(purchaseUrl,providerUrl)||telegramLink(purchaseUrl)?.kind==='product')||direct===purchaseUrl))purchaseUrl=direct;
    else if(!imported&&!newUrl)purchaseUrl='';
  }
  const result={url,purchaseUrl};
  const previousTarget=linkView(prev,providerUrl).productUrl;
  const newTarget=linkView(result,providerUrl).productUrl;
  result.linkCheck=prev.linkCheck&&previousTarget&&previousTarget===newTarget?prev.linkCheck:null;
  return result;
}
export function publicProductUrl(raw,source){
  try{if(typeof raw!=='string'||!raw.trim()||raw.trim().startsWith('#'))return '';const u=new URL(raw,source);return u.origin===new URL(source).origin?productLink(u.href,''):'';}catch{return '';}
}
export async function checkOfferUrl(value,{resolver=lookup,head}={}){
  const u=new URL(offerUrl(value));
  if(!PUBLIC_OFFER_HOSTS.has(u.hostname)||u.search||u.hash||u.port||!productLink(value,''))return 'review';
  try{
    let addr;
    const dns=(host,opts)=>Promise.race([
      resolver(host,opts),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('DNS')),2800);t.unref();})
    ]);
    const {validatePublicApiUrl}=await import('./generic-api.mjs');
    await validatePublicApiUrl(u.origin,async(host,opts)=>{const list=await dns(host,opts);addr=list[0];return list;});
    const code=head?await head(u,addr):await new Promise((resolve,reject)=>{
      const req=request(u,{method:'HEAD',autoSelectFamily:false,signal:AbortSignal.timeout(5000),lookup:(_host,_opts,cb)=>cb(null,addr.address,addr.family)},res=>{res.resume();resolve(res.statusCode);});
      req.on('error',reject);req.end();
    });
    if(code>=200&&code<300)return 'reachable';
    if(code===404||code===410)return 'unavailable';
    if(code===401||code===403)return 'access';
    return 'review'; // Redirects, rate limits and unsupported HEAD are inconclusive.
  }catch{return 'review';}
}
