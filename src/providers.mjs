import {parseHTML} from 'linkedom';
import {publicProductUrl} from './offer-links.mjs';
// Conector HTTP ligero: solo dominios conocidos, sin navegador permanente ni credenciales.
// JSON-LD produce candidatos para revisar, nunca inventa duración, garantía o stock.
const allowed = new Set(['streamingtecno.com','gudfy.com','provstreaming.vendraly.com','www.discountzar.com','premium-latam-31.marketflixmedia.com','cuentasbo.com','www.cuentasbo.com','www.aflixamarketplace.com','aflixamarketplace.com']);
export function extractSiteCards(html,source){
  const host=new URL(source).hostname,{document}=parseHTML(html),rows=[];
  const clean=v=>String(v||'').replace(/\s+/g,' ').trim();
  const text=(el,selector)=>clean(el.querySelector(selector)?.textContent);
  const duration=label=>{const m=label.normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/\b(\d+)\s*(meses|mes|dias|dia|anos|ano)\b/i);return m?{duration:Number(m[1])*(/^ano/i.test(m[2])?12:1),unit:/mes|ano/i.test(m[2])?'meses':'dias'}:{duration:null,unit:'pendiente'};};
  if(host==='gudfy.com')for(const card of document.querySelectorAll('article.mp-card')){
    const product=text(card,'.mp-card-hero-name'),priceText=text(card,'.mp-price-main'),match=priceText.match(/USD\s+(\d+(?:[.,]\d{1,2})?)/i);
    const relative=card.querySelector('.mp-card-primary-link')?.getAttribute('href');
    if(!product||!match||!relative)continue;
    const chips=[...card.querySelectorAll('.mp-public-offer-chip[title]')].map(c=>c.getAttribute('title'));
    const plan=chips.find(c=>/\b\d+\s*(mes|día|dia|año)/i.test(c))||'';
    const access=text(card,'.mp-offer-type'),guarantee=text(card,'.mp-mod-warranty')||'Por confirmar';
    const from=/desde/i.test(priceText);
    const url=publicProductUrl(relative,source);if(!url)continue;
    rows.push({product:product.slice(0,150),price:from?null:match[1].replace(',','.'),priceLabel:priceText,currency:'USD',url,variant:clean(access+' · '+plan).slice(0,150),...duration(plan),guarantee,stock:null,seller:text(card,'.mp-card-seller-link'),profiles:null,devices:null,notes:(from?'Precio desde: no es un precio unitario confirmado. ':'')+chips.join(' · ')});
  }
  if(host==='premium-latam-31.marketflixmedia.com')for(const priceEl of document.querySelectorAll('.fs-15 .text-primary')){
    const match=clean(priceEl.textContent).match(/^(\d+(?:,\d{1,2})?)\s*Bs$/i);if(!match)continue;
    const card=priceEl.parentElement.parentElement,a=card.querySelector('h3 a[href*="/product/"]');if(!a)continue;
    const url=publicProductUrl(a.getAttribute('href'),source);if(!url)continue;
    const name=clean(a.textContent),simple=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    const warranty=simple.match(/garantia\s*(\d+\s*(?:dias|dia|meses|mes|anos|ano))/i);
    const servicePart=simple.split(/garantia/i)[0];
    rows.push({product:name.slice(0,150),variant:name.slice(0,150),price:match[1].replace(',','.'),currency:'BOB',url,...duration(servicePart),guarantee:warranty?warranty[1]:'Por confirmar',stock:null,seller:text(card,'a[href*="/shop/"]'),profiles:null,devices:null,notes:'Observación de la página pública indicada. Confirmar disponibilidad y condiciones antes de comprar.'});
  }
  return rows.slice(0,80);
}
export function extractProducts(html,source){
  const found=[];
  function visit(v){
    if(!v||typeof v!=='object')return;
    if(Array.isArray(v)){v.forEach(visit);return;}
    if([v['@type']].flat().includes('Product')&&typeof v.name==='string'){
      for(const offer of [v.offers].flat().filter(Boolean)){
        if(!/^\d+(\.\d{1,6})?$/.test(String(offer.price))||!['BOB','USD','USDT'].includes(offer.priceCurrency))continue;
        const productUrl=publicProductUrl(v.url,source)||publicProductUrl(offer.url,source)||publicProductUrl(source,source);
        const purchaseUrl=publicProductUrl(offer.url,source);
        const a=typeof offer.availability==='string'?offer.availability.match(/^https?:\/\/schema\.org\/(InStock|OutOfStock|SoldOut|Discontinued)$/i)?.[1]?.toLowerCase():null;
        const availabilitySignal=a==='instock'?'available':a==='outofstock'||a==='soldout'?'out_of_stock':a==='discontinued'?'unavailable':null;
        const variant=typeof v.model==='string'?v.model.slice(0,150):'Por confirmar';
        found.push({product:v.name.slice(0,150),price:String(offer.price),currency:offer.priceCurrency,url:productUrl||source,purchaseUrl:purchaseUrl===productUrl?'':purchaseUrl,variant,guarantee:'Por confirmar',stock:null,availabilitySignal:productUrl?availabilitySignal:null});
      }
    }
    for(const value of Object.values(v))if(typeof value==='object')visit(value);
  }
  for(const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{visit(JSON.parse(match[1]));}catch{/* Datos incompletos no se importan. */}
  }
  const keys=new Set();return found.filter(x=>{const k=JSON.stringify(x);if(keys.has(k))return false;keys.add(k);return true;}).slice(0,80);
}
export async function scanProvider(provider,fetcher=fetch){
  const checkedAt=new Date().toISOString();
  const manual=message=>({status:'manual',message:'No compatible / Requiere revisión manual. '+message,checkedAt,candidates:[]});
  if(provider.loginRequired)return manual('No existe un conector autenticado validado para este proveedor en el plan gratuito. No se solicitan ni guardan contraseñas.');
  let url;try{url=new URL(provider.url);}catch{return manual('Configura la URL del proveedor.');}
  if(url.protocol!=='https:'||!allowed.has(url.hostname)||url.port||url.username||url.password)return manual('Este dominio necesita un conector revisado antes de permitir solicitudes del servidor.');
  try{
    const r=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(12000),headers:{'User-Agent':'JacareStore/4 public-catalog-check','Accept':'text/html'}});
    if(!r.ok)return manual('El sitio respondió '+r.status+'. No se eluden bloqueos ni redirecciones.');
    if(!r.headers.get('content-type')?.includes('text/html'))return manual('El formato recibido no es HTML público.');
    const reader=r.body.getReader(),chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1500000){await reader.cancel();return manual('La página supera el límite de lectura ligera.');}chunks.push(value);}
    const html=Buffer.concat(chunks).toString('utf8');
    const specific=extractSiteCards(html,url.href);
    const candidates=specific.length?specific:extractProducts(html,url.href);
    if(!candidates.length)return manual('La página no expone ofertas estructuradas verificables sin ejecutar su aplicación. Usa el catálogo manual.');
    return {status:'public',checkedAt,message:'Página pública revisada: '+url.href+'. Solo se leyó esta página, no todo el catálogo ni páginas privadas. Confirma condiciones y precios desde; no es una sesión autenticada.',candidates};
  }catch{return manual('No se pudo completar la lectura segura (tiempo de espera, TLS o conexión).');}
}
