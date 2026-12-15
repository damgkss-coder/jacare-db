import {browserSources,validateBrowserBatch} from '../../src/browser-collector.mjs';

export const provider='tiendastream';
const {origin,catalog}=browserSources[provider];

export function catalogUrl(raw){
  if(!raw)return null;
  try{
    const url=new URL(raw,origin);
    return url.origin===origin&&!url.username&&!url.password&&(!url.search||url.search==='?elx_cur=usd_us')&&!url.hash&&
      /^\/shop\/(?:page\/(?:[2-9]|10)\/)?$/.test(url.pathname)?url.href:null;
  }catch{return null;}
}

export function allowedRead(url,method,type){
  if(method!=='GET')return false;
  if(type==='document')return Boolean(catalogUrl(url));
  if(!['script','stylesheet','image','font'].includes(type))return false;
  try{
    const u=new URL(url);
    return u.origin===origin&&/^\/wp-(?:content|includes)\/[A-Za-z0-9_./%~-]+\.(?:css|js|png|jpe?g|webp|svg|woff2?|gif|ico|avif)$/i.test(u.pathname);
  }catch{return false;}
}

export function parseCard(card){
  const title=card?.title?.trim();
  const match=card?.price?.trim().match(/^\$\s*(\d{1,7}\.\d{2})\s*USD$/i);
  if(!title||title.length>150||!match||Number(match[1])<=0)return null;
  return {variant:title,seller:'Tienda Stream',price:match[1],priceSymbol:'USD',
    stock:card.soldOut?0:null,availability:card.soldOut?'out_of_stock':'unknown',delivery:null};
}

export async function readTienda(page,{reuse=false}={}){
  let next=reuse?catalogUrl(page.url()):catalog,rawCount=0;
  if(!next)throw Error('Abrí la opción Tienda y verificá que se vean las fichas en USD.');
  const products=new Map(),visited=new Set();
  while(next&&!visited.has(next)&&visited.size<10){
    visited.add(next);
    if(!reuse){
      let response;
      try{response=await page.goto(next,{waitUntil:'domcontentloaded',timeout:20000});}
      catch{throw Error('Tienda Stream: no se abrió la página '+visited.size+' del catálogo. La sesión pudo vencer; se detuvo sin reintentar.');}
      if(!response?.ok())throw Error('Tienda Stream: catálogo no accesible (HTTP '+(response?.status?.()??'sin respuesta')+'). No se reintentó.');
      if(!catalogUrl(page.url()))throw Error('Tienda Stream: la página ya no está en el catálogo. No se reintentó.');
    }
    reuse=false;
    try{await page.locator('li.product .woocommerce-loop-product__title').first().waitFor({state:'visible',timeout:12000});}
    catch{throw Error('Tienda Stream: la página '+visited.size+' cargó, pero no mostró fichas de producto.');}
    const snapshot=await page.evaluate(()=>{
      const view=e=>e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
      const cards=Array.from(document.querySelectorAll('li.product')).filter(view).map(card=>{
        const title=card.querySelector('.woocommerce-loop-product__title');
        const price=card.querySelector('.price');
        const current=price?.querySelector('ins');
        return {href:title?.querySelector('a')?.href||title?.closest('a')?.href||card.querySelector('a.woocommerce-LoopProduct-link')?.href,
          title:title?.innerText,price:current?.innerText||price?.innerText,
          soldOut:/\bAGOTADO\b/i.test(card.innerText)||card.classList.contains('outofstock')};
      });
      return {cards,next:document.querySelector('.woocommerce-pagination a.next, a.next.page-numbers')?.href||null};
    });
    rawCount+=snapshot.cards.length;
    for(const card of snapshot.cards){
      let href;try{href=new URL(card.href);}catch{continue;}
      if(href.origin!==origin||!href.pathname.startsWith('/product/'))continue;
      const row=parseCard(card);
      if(row)products.set(href.pathname,row);
    }
    next=catalogUrl(snapshot.next);
    if(snapshot.next&&!next)throw Error('Tienda Stream cambió su paginación; no se envió una lectura incompleta.');
  }
  if(!products.size)throw Error('Tienda Stream: no encontré precios en USD. Elegí USD (USA) en la tienda y verificá que se vean precios.');
  if(next||products.size>250)throw Error('No se pudo verificar un catálogo acotado de Tienda Stream.');
  const batch=validateBrowserBatch({source:provider,checkedAt:new Date().toISOString(),
    status:products.size===rawCount?'success':'partial',rows:[...products.values()]});
  if(!batch.rows.length)throw Error('No se confirmaron productos con precio.');
  return batch;
}
