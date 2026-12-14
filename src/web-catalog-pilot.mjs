import {parseHTML} from 'linkedom';
import {isDeepStrictEqual} from 'node:util';

const idPattern=/^(?!(?:constructor|prototype)$)[a-zA-Z0-9][a-zA-Z0-9_-]{0,109}$/;
const clean=(v,n=150)=>typeof v==='string'&&v.trim().length<=n?v.trim():'';
const amount=/^(?=.*[1-9])[0-9]{1,8}(?:\.[0-9]{1,6})?$/;
const states=new Set(['available','out_of_stock','unknown']);
const currencies=new Set(['USD','USDT','BOB']);
const units=new Set(['dias','meses','unico','pendiente']);
const MAX_ROWS=25;

function normalize(raw,id){
  if(raw?.id!==id)throw Error('No coincide el identificador de la ficha.');
  const product=clean(raw.product),variant=clean(raw.variant),price=clean(raw.price,18);
  const currency=clean(raw.currency,4),unit=clean(raw.unit,12);
  const duration=raw.duration??null,stock=raw.stock??null;
  const availability=raw.availability||'unknown';
  if(!product||!variant||!amount.test(price)||!currencies.has(currency)||!units.has(unit)||
    (['dias','meses'].includes(unit)?!Number.isSafeInteger(duration)||duration<1||duration>999:duration!==null)||
    !states.has(availability)||
    (stock!==null&&(!Number.isSafeInteger(stock)||stock<0||stock>1e9))||
    (stock===0&&availability==='available')||(stock>0&&availability==='out_of_stock'))throw Error('Ficha incompleta o contradictoria.');
  return {id,product,variant,price,currency,duration,unit,availability,stock};
}

// This parser reads controlled test markup only. An authorized portal adapter must
// separately implement and verify the portal's actual selectors or export format.
export function parseControlledCard(html) {
  if(typeof html!=='string'||html.length>150_000)throw Error('Ficha inválida.');
  const {document}=parseHTML(html);
  const cards=document.querySelectorAll('[data-pilot-offer]');
  if(cards.length!==1)throw Error('Se esperaba una ficha exacta.');
  const card=cards[0],attr=k=>card.getAttribute('data-'+k);
  const field=k=>card.querySelector('[data-field="'+k+'"]')?.textContent;
  const digits=k=>{
    const v=attr(k);if(v===null||v==='')return null;
    if(!/^[0-9]{1,10}$/.test(v))throw Error('Cantidad inválida.');
    return Number(v);
  };
  return {id:attr('pilot-offer'),product:field('product'),variant:field('variant'),price:field('price')?.trim().replace(',','.'),
    currency:attr('currency'),duration:digits('duration'),unit:attr('unit'),availability:attr('availability'),stock:digits('stock')};
}

// Isolated archive pilot. No built-in networking, stock publication or production route.
export async function runWebCatalogPilot(store,{providerId,ids,readCard,parseCard=parseControlledCard,now=new Date()}){
  if(typeof providerId!=='string'||!idPattern.test(providerId)||!Array.isArray(ids)||ids.length===0||ids.length>MAX_ROWS||
    new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!idPattern.test(id))||
    typeof readCard!=='function'||typeof parseCard!=='function')throw Error('Lote de fichas inválido.');
  const checkedAt=now.toISOString();
  const reads=[];
  for(const id of ids){
    try{reads.push({id,value:normalize(parseCard(await readCard(id)),id)});}
    catch{reads.push({id,value:null});}
  }
  return store.change('pilot:web-catalog',null,state=>{
    const providers=state.providers||[];
    if(!providers.some(p=>p.id===providerId&&!p.archived))throw Error('Proveedor del piloto no disponible.');
    const all=state.webCatalogPilot||(state.webCatalogPilot={});
    const rows=Object.hasOwn(all,providerId)?all[providerId]:(all[providerId]={});
    const totals={created:0,changed:0,unchanged:0,stale:0,unread:0};
    for(const {id,value} of reads){
      const old=Object.hasOwn(rows,id)?rows[id]:null;
      if(old&&old.checkedAt>checkedAt)continue;
      if(!value){
        rows[id]=old?.observation?{...old,checkedAt,status:'stale'}:{checkedAt,status:'unread',observation:null};
        totals[old?.observation?'stale':'unread']++;
      }else{
        totals[!old?.observation?'created':isDeepStrictEqual(old.observation,value)?'unchanged':'changed']++;
        rows[id]={checkedAt,status:'archived_sample',observation:value,lastSuccessfulReadAt:checkedAt};
      }
    }
    return totals;
  });
}
