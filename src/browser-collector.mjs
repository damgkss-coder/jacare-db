import {createHash} from 'node:crypto';

export const BROWSER_COLLECTOR_AUDIENCE='https://jacare-db.onrender.com/api/internal/browser-catalog';
const origin='https://tecnoplataformas.com';
const aflixaOrigin='https://www.aflixamarketplace.com';
export const browserSources=Object.freeze({
  tecno:{origin,priceSymbol:':origin+'/home',providerAliases:['tecnostreaming']},
  aflixa:{origin:aflixaOrigin,priceSymbol:'Bs',providerAliases:['aflixamarketplace','aflixa'],pages:[
    '/product/canva-pro-global-invitacion-a-correo-del-cliente-se-puede-renovar-con-otra-invitacion-1',
    '/product/spotify-1-mes','/product/netflix-6','/product/netflix-6-x092v'
  ]},
  premiumlatam:{origin:'https://premium-latam-31.marketflixmedia.com',priceSymbol:'Bs',providerAliases:['premiumlatam'],pages:[
    '/product/disney-premium-espn-perfil-1-mes-entrega-automatica',
    '/product/netflix-4k-perfil-1-mes-entrega-automatica',
    '/product/prime-video-perfil-1-mes-entrega-automatica',
    '/product/gx-tv-1-mes-cuenta-completa-entrega-automatica'
  ]}
});
const normalize=s=>String(s??'').replace(/\s+/g,' ').trim();
const alias=s=>normalize(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const bounded=(s,n)=>typeof s==='string'&&normalize(s).length<=n?normalize(s):'';

export function parseTecnoCard({title,text}={}){
  const variant=bounded(title,150);
  if(!variant||typeof text!=='string'||text.length>4000)return null;
  const lines=text.split('\n').map(normalize).filter(Boolean);
  const prices=lines.flatMap((s,i)=>{
    const m=s.match(/^\$\s*(\d{1,7}[.,]\d{2})$/);
    return m?[{price:m[1].replace(',','.'),index:i}]:[];
  });
  // On sale cards two distinct displayed prices need a verified current-price selector.
  if(!prices.length||new Set(prices.map(x=>x.price)).size!==1)return null;
  const first=prices[0],seller=bounded(lines[first.index-1],100);
  if(!seller||Number(first.price)<=0)return null;
  const delivery=lines.find(x=>x==='Autoentrega'||x==='A pedido')||null;
  const badge=lines.flatMap(l=>{let m=l.match(/^(?:🟢|🔴)\s*(Agotado|Ilimitado|\d{1,8}\s+uds)$/i);return m?[m[1]]:[];});
  if(badge.length!==1)return null;
  const stock=badge[0]==='Agotado'?0:/^\d/.test(badge[0])?parseInt(badge[0],10):null;
  const availability=stock===0?'out_of_stock':delivery==='A pedido'?'on_request':stock>0?'available':'unknown';
  return {variant,seller,price:first.price,priceSymbol:'$',stock,availability,delivery};
}

export function parseAflixaCard({title,text}={}){
  const variant=bounded(title,150);if(!variant||typeof text!=='string'||text.length>50000)return null;
  const lines=text.split('\n').map(normalize).filter(Boolean);
  const sellerAt=lines.findIndex(l=>/^Vendido por:$/i.test(l)), priceAt=lines.findIndex((l,i)=>i>sellerAt&&/^Precio:$/i.test(l));
  if(sellerAt<0||priceAt<sellerAt||priceAt-sellerAt>15)return null;
  const seller=bounded(lines[sellerAt+1],100);
  const section=lines.slice(priceAt,priceAt+15);
  const discountAt=section.findIndex(l=>/^Precio de descuento:$/i.test(l));
  const price=(section[(discountAt>=0?discountAt:0)+1]||'').match(/^(\d{1,7}[.,]\d{2})\s*Bs\s*(?:\/1)?$/i)?.[1]?.replace(',','.');
  if(!seller||!price||Number(price)<=0)return null;
  const stockText=section.find(l=>/^\(?\d{1,8}\s+disponibles?\)?$/i.test(l));
  const stock=stockText?Number(stockText.match(/\d+/)[0]):null;
  return {variant,seller,price,priceSymbol:'Bs',stock,availability:stock===0?'out_of_stock':stock>0?'available':'unknown',delivery:null};
}

export function parsePremiumLatamCard({title,text}={}){
  const row=parseAflixaCard({title,text});
  if(!row||alias(row.seller)!=='premiumlatam')return null;
  const onRequest=/\b(?:PEDIDO|POR ENCARGO)\b/i.test(row.variant);
  return {...row,availability:row.stock===0?'out_of_stock':onRequest?'on_request':row.availability,
    delivery:onRequest?'A pedido':/\bENTREGA AUTOM[ÁA]TICA\b/i.test(row.variant)?'Autoentrega':null};
}

export function validateBrowserBatch(payload,now=Date.now()){
  const source=Object.hasOwn(browserSources,payload?.source)?browserSources[payload.source]:null;
  const at=typeof payload?.checkedAt==='string'?Date.parse(payload.checkedAt):NaN;
  if(!source||!Number.isFinite(at)||at<now-900000||at>now+60000||!['success','partial','needs_access','read_error'].includes(payload.status)||
    !Array.isArray(payload.rows)||payload.rows.length>250)throw Error('Lote no válido.');
  if((['success','partial'].includes(payload.status))!==Boolean(payload.rows.length))throw Error('Lote no válido.');
  const rows=new Map(),duplicates=new Set();
  for(const r of payload.rows){
    const variant=bounded(r?.variant,150),seller=bounded(r?.seller,100),price=bounded(r?.price,12);
    const delivery=r?.delivery??null,stock=r?.stock??null;
    if(!variant||!seller||!/^\d{1,7}\.\d{2}$/.test(price)||Number(price)<=0||r.priceSymbol!==source.priceSymbol||
      ![null,'Autoentrega','A pedido'].includes(delivery)||!['available','on_request','out_of_stock','unknown'].includes(r.availability)||
      (stock!==null&&(!Number.isSafeInteger(stock)||stock<0||stock>1e8))||
      (r.availability==='out_of_stock')!==(stock===0)||(r.availability==='available'&&!(stock>0)))throw Error('Ficha no válida.');
    // Never match listings by name alone when publishing or updating inventory.
    // This key is an observation key within this source only.
    const id=createHash('sha256').update(JSON.stringify([seller.toLowerCase(),variant.toLowerCase()])).digest('hex');
    if(rows.has(id)){duplicates.add(id);rows.delete(id);}
    if(!duplicates.has(id))rows.set(id,{id,variant,seller,price,priceSymbol:r.priceSymbol,stock,availability:r.availability,delivery});
  }
  const status=duplicates.size?(rows.size?'partial':'read_error'):payload.status;
  return {source:payload.source,checkedAt:new Date(at).toISOString(),status,rows:[...rows.values()]};
}

export function recordBrowserBatch(state,batch){
  const source=browserSources[batch.source];
  const matches=(state.providers||[]).filter(p=>!p.archived&&source.providerAliases.includes(alias(p.name)));
  if(matches.length!==1)throw Error('Vincula un único distribuidor activo para esta fuente.');
  const p=matches[0],last=p.browserCatalog;
  if(last?.checkedAt>=batch.checkedAt)return {ok:true,duplicate:true,count:last.rows.length};
  const previous=new Map((last?.rows||[]).map(row=>[row.id,{...row,stale:true}]));
  for(const row of batch.rows)previous.set(row.id,{...row,lastSeenAt:batch.checkedAt,stale:false});
  const rows=[...previous.values()].sort((a,b)=>Number(a.stale)-Number(b.stale)||b.lastSeenAt.localeCompare(a.lastSeenAt)).slice(0,250);
  p.browserCatalog={checkedAt:batch.checkedAt,status:batch.status,rows};
  return {ok:true,count:batch.rows.length};
}
,catalog:origin+'/home',providerAliases:['tecnostreaming']},
  aflixa:{origin:aflixaOrigin,providerAliases:['aflixamarketplace','aflixa'],pages:[
    '/product/canva-pro-global-invitacion-a-correo-del-cliente-se-puede-renovar-con-otra-invitacion-1',
    '/product/spotify-1-mes','/product/netflix-6','/product/netflix-6-x092v'
  ]}
});
const normalize=s=>String(s??'').replace(/\s+/g,' ').trim();
const alias=s=>normalize(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const bounded=(s,n)=>typeof s==='string'&&normalize(s).length<=n?normalize(s):'';

export function parseTecnoCard({title,text}={}){
  const variant=bounded(title,150);
  if(!variant||typeof text!=='string'||text.length>4000)return null;
  const lines=text.split('\n').map(normalize).filter(Boolean);
  const prices=lines.flatMap((s,i)=>{
    const m=s.match(/^\$\s*(\d{1,7}[.,]\d{2})$/);
    return m?[{price:m[1].replace(',','.'),index:i}]:[];
  });
  // On sale cards two distinct displayed prices need a verified current-price selector.
  if(!prices.length||new Set(prices.map(x=>x.price)).size!==1)return null;
  const first=prices[0],seller=bounded(lines[first.index-1],100);
  if(!seller||Number(first.price)<=0)return null;
  const delivery=lines.find(x=>x==='Autoentrega'||x==='A pedido')||null;
  const badge=lines.flatMap(l=>{let m=l.match(/^(?:🟢|🔴)\s*(Agotado|Ilimitado|\d{1,8}\s+uds)$/i);return m?[m[1]]:[];});
  if(badge.length!==1)return null;
  const stock=badge[0]==='Agotado'?0:/^\d/.test(badge[0])?parseInt(badge[0],10):null;
  const availability=stock===0?'out_of_stock':delivery==='A pedido'?'on_request':stock>0?'available':'unknown';
  return {variant,seller,price:first.price,priceSymbol:'$',stock,availability,delivery};
}

export function parseAflixaCard({title,text}={}){
  const variant=bounded(title,150);if(!variant||typeof text!=='string'||text.length>50000)return null;
  const lines=text.split('\n').map(normalize).filter(Boolean);
  const sellerAt=lines.findIndex(l=>/^Vendido por:$/i.test(l)), priceAt=lines.findIndex((l,i)=>i>sellerAt&&/^Precio:$/i.test(l));
  if(sellerAt<0||priceAt<sellerAt||priceAt-sellerAt>15)return null;
  const seller=bounded(lines[sellerAt+1],100);
  const section=lines.slice(priceAt,priceAt+15);
  const discountAt=section.findIndex(l=>/^Precio de descuento:$/i.test(l));
  const price=(section[(discountAt>=0?discountAt:0)+1]||'').match(/^(\d{1,7}[.,]\d{2})\s*Bs\s*(?:\/1)?$/i)?.[1]?.replace(',','.');
  if(!seller||!price||Number(price)<=0)return null;
  const stockText=section.find(l=>/^\(?\d{1,8}\s+disponibles?\)?$/i.test(l));
  const stock=stockText?Number(stockText.match(/\d+/)[0]):null;
  return {variant,seller,price,priceSymbol:'Bs',stock,availability:stock===0?'out_of_stock':stock>0?'available':'unknown',delivery:null};
}

export function validateBrowserBatch(payload,now=Date.now()){
  const source=Object.hasOwn(browserSources,payload?.source)?browserSources[payload.source]:null;
  const at=typeof payload?.checkedAt==='string'?Date.parse(payload.checkedAt):NaN;
  if(!source||!Number.isFinite(at)||at<now-900000||at>now+60000||!['success','partial','needs_access','read_error'].includes(payload.status)||
    !Array.isArray(payload.rows)||payload.rows.length>250)throw Error('Lote no válido.');
  if((['success','partial'].includes(payload.status))!==Boolean(payload.rows.length))throw Error('Lote no válido.');
  const rows=new Map(),duplicates=new Set();
  for(const r of payload.rows){
    const variant=bounded(r?.variant,150),seller=bounded(r?.seller,100),price=bounded(r?.price,12);
    const delivery=r?.delivery??null,stock=r?.stock??null;
    if(!variant||!seller||!/^\d{1,7}\.\d{2}$/.test(price)||Number(price)<=0||r.priceSymbol!==(payload.source==='aflixa'?'Bs':'$')||
      ![null,'Autoentrega','A pedido'].includes(delivery)||!['available','on_request','out_of_stock','unknown'].includes(r.availability)||
      (stock!==null&&(!Number.isSafeInteger(stock)||stock<0||stock>1e8))||
      (r.availability==='out_of_stock')!==(stock===0)||(r.availability==='available'&&!(stock>0)))throw Error('Ficha no válida.');
    // Never match listings by name alone when publishing or updating inventory.
    // This key is an observation key within this source only.
    const id=createHash('sha256').update(JSON.stringify([seller.toLowerCase(),variant.toLowerCase()])).digest('hex');
    if(rows.has(id)){duplicates.add(id);rows.delete(id);}
    if(!duplicates.has(id))rows.set(id,{id,variant,seller,price,priceSymbol:r.priceSymbol,stock,availability:r.availability,delivery});
  }
  const status=duplicates.size?(rows.size?'partial':'read_error'):payload.status;
  return {source:payload.source,checkedAt:new Date(at).toISOString(),status,rows:[...rows.values()]};
}

export function recordBrowserBatch(state,batch){
  const source=browserSources[batch.source];
  const matches=(state.providers||[]).filter(p=>!p.archived&&source.providerAliases.includes(alias(p.name)));
  if(matches.length!==1)throw Error('Vincula un único distribuidor activo para esta fuente.');
  const p=matches[0],last=p.browserCatalog;
  if(last?.checkedAt>=batch.checkedAt)return {ok:true,duplicate:true,count:last.rows.length};
  const previous=new Map((last?.rows||[]).map(row=>[row.id,{...row,stale:true}]));
  for(const row of batch.rows)previous.set(row.id,{...row,lastSeenAt:batch.checkedAt,stale:false});
  const rows=[...previous.values()].sort((a,b)=>Number(a.stale)-Number(b.stale)||b.lastSeenAt.localeCompare(a.lastSeenAt)).slice(0,250);
  p.browserCatalog={checkedAt:batch.checkedAt,status:batch.status,rows};
  return {ok:true,count:batch.rows.length};
}
