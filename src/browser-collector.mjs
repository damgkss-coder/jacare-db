import {createHash} from 'node:crypto';

export const BROWSER_COLLECTOR_AUDIENCE='https://jacare-db.onrender.com/api/internal/browser-catalog';
const origin='https://tecnoplataformas.com';
const aflixaOrigin='https://www.aflixamarketplace.com';
export const browserSources=Object.freeze({
  tiendastream:{origin:'https://tiendastream.com',catalog:'https://tiendastream.com/shop/',priceSymbol:'USD',providerAliases:['tiendastream']},
  tecno:{origin,priceSymbol:'$',catalog:origin+'/home',providerAliases:['tecnostreaming']},
  aflixa:{origin:aflixaOrigin,priceSymbol:'Bs',providerAliases:['aflixamarketplace','aflixa'],pages:[
    '/product/canva-pro-global-invitacion-a-correo-del-cliente-se-puede-renovar-con-otra-invitacion-1',
    '/product/spotify-1-mes','/product/netflix-6','/product/netflix-6-x092v'
  ]},
  premiumlatam:{origin:'https://premium-latam-31.marketflixmedia.com',priceSymbol:'Bs',providerAliases:['premiumlatam'],pages:[
    '/product/disney-premium-espn-perfil-1-mes-entrega-automatica',
    '/product/netflix-4k-perfil-1-mes-entrega-automatica',
    '/product/prime-video-perfil-1-mes-entrega-automatica',
    '/product/gx-tv-1-mes-cuenta-completa-entrega-automatica'
  ]},
  kous:{origin:'https://kous.lat',catalog:'https://kous.lat/store/kous',priceSymbol:'R$',providerAliases:['kousstore']},
  bolivias1:{origin:'https://www.1bolivias.com',catalog:'https://www.1bolivias.com/',priceSymbol:'Bs',providerAliases:['1bolivias']},
  lion:{origin:'https://www.liontechstore.com',catalog:'https://www.liontechstore.com/streaming/',priceSymbol:'USD',providerAliases:['liontechstore']},
  cuentasbo:{origin:'https://cuentasbo.com',priceSymbol:'Bs',providerAliases:['cuentasbo'],pages:[
    '/spotify-premium-bolivia/','/netflix-bolivia/','/youtube-premium-en-bolivia/','/disney-premium-bolivia/'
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

export function parseCuentasBoVariant({title,labels,price,inStock}={}){
  if(!bounded(title,115)||!Array.isArray(labels)||labels.length!==2||
    labels.some(x=>!bounded(x,32))||typeof inStock!=='boolean'||typeof price!=='number'||!Number.isFinite(price)||price<=0||price>=1e7)return null;
  const variant=bounded([title,...labels].join(' · '),150);
  if(!variant)return null;
  return {variant,seller:'Cuentas Bo',price:price.toFixed(2),priceSymbol:'Bs',stock:inStock?null:0,
    availability:inStock?'available':'out_of_stock',delivery:null};
}
export function parseKousCard({title,text,prices}={}){
  const variant=bounded(title,150);
  if(!variant||typeof text!=='string'||text.length>6000||!Array.isArray(prices)||prices.length!==1)return null;
  const price=normalize(prices[0]).match(/^R\$\s*(\d{1,7}),(\d{2})$/);
  if(!price||Number(price[1]+'.'+price[2])<=0)return null;
  const lines=text.split('\n').map(normalize);
  const quantities=lines.flatMap(l=>{const m=l.match(/^(\d{1,8})\s+em estoque$/iu);return m?[Number(m[1])]:[];});
  const soldOut=lines.some(l=>/^esgotado$/iu.test(l));
  if(quantities.length>1||soldOut&&quantities.some(q=>q!==0)||!soldOut&&!quantities.length)return null;
  const stock=soldOut?0:quantities[0];
  return {variant,seller:'Kous Store',price:Number(price[1])+'.'+price[2],priceSymbol:'R$',stock,availability:stock===0?'out_of_stock':'available',delivery:null};
}

function observedMoney(value){
  const n=Number(value);
  return Number.isFinite(n)&&n>0&&n<1e7?n.toFixed(2):null;
}
export function parse1BoliviasPlan({platform,level,displayPrice,billing,screens,capacity,soldOut}={}){
  const brand=normalize(platform).match(/^(ChatGPT|Claude|Grok|Gemini) en Bolivia$/iu)?.[1];
  const plan=bounded(level,40), price=normalize(displayPrice).match(/^(\d{1,7}(?:[.,]\d{2})?)\s+Bs$/iu)?.[1];
  if(!brand||!plan||!price||normalize(billing)!=='por mes'||typeof soldOut!=='boolean')return null;
  const chosen=normalize(screens);
  if(chosen&&!/^1 Pantalla$/iu.test(chosen))return null;
  const amount=observedMoney(price.replace(',','.'));
  if(!amount)return null;
  const status=normalize(capacity);
  if(soldOut&&/^Cupos disponibles$/iu.test(status))return null;
  const variant=[brand+' '+plan,'1 mes',chosen,brand==='Gemini'?'Nuevo acceso':null].filter(Boolean).join(' · ');
  return {variant,seller:'1Bolivias',price:amount,priceSymbol:'Bs',stock:soldOut?0:null,availability:soldOut?'out_of_stock':/^Cupos disponibles$/iu.test(status)?'available':'unknown',delivery:null};
}

export function parseLionVariant({title,row}={}){
  if(!bounded(title,120)||!row||row.is_visible!==true||row.contact!==false||typeof row.available!=='boolean'||
    !Number.isSafeInteger(row.id)||row.id<=0)return null;
  const displayed=normalize(row.price_short).match(/^\$\s*(\d{1,7}\.\d{2})\s+USD$/iu)?.[1];
  if(!displayed||typeof row.price_number!=='number'||Number(displayed)!==row.price_number)return null;
  const amount=observedMoney(row.price_number);
  if(!amount)return null;
  const stock=row.stock===null?null:Number.isInteger(row.stock)&&row.stock>=0&&row.stock<=1e8?row.stock:undefined;
  if(stock===undefined||(!row.available&&stock>0)||(row.available&&stock===0))return null;
  const labels=[row.option0,row.option1,row.option2].filter(v=>v!=null&&v!=='').map(v=>bounded(v,48));
  if(labels.some(v=>!v))return null;
  const variant=bounded([title,...labels].join(' · '),150);
  if(!variant)return null;
  return {variant,seller:'Lion Tech Store',price:amount,priceSymbol:'USD',stock:row.available?stock:0,availability:row.available?'available':'out_of_stock',delivery:null};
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
      (r.availability==='out_of_stock')!==(stock===0)||(r.availability==='available'&&!(stock>0)&&!(['cuentasbo','bolivias1','lion'].includes(payload.source)&&stock===null)))throw Error('Ficha no válida.');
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
