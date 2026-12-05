import { configure } from './config.mjs';

export const MAX_BULK_OFFERS=500;
const normalize=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const labelKey=(product,variant)=>JSON.stringify([normalize(product),normalize(variant)]);
const legacyId=variant=>/^(?:Canboso )?ID (.+)$/.exec(variant||'')?.[1]||'';
function indexOne(map,key,row){
  if(!key)return;
  if(!map.has(key))map.set(key,row);
  else if(map.get(key)!==row)map.set(key,null);
}

export function importOffers(state,providerId,offers){
  if(!state.providers.some(p=>p.id===providerId&&!p.archived))throw Error('Proveedor no disponible.');
  const bySource=new Map(),byName=new Map(),legacySources=new Map();
  for(const offer of state.offers){
    if(offer.archived||offer.providerId!==providerId)continue;
    indexOne(bySource,offer.sourceId,offer);
    indexOne(byName,labelKey(offer.product,offer.variant),offer);
    if(!offer.sourceId)indexOne(legacySources,legacyId(offer.variant),offer);
  }
  let created=0,updated=0;
  const rejected=[];
  for(const [index,raw] of offers.entries()){
    try{
      if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Fila inválida.');
      const product=typeof raw.product==='string'?raw.product.trim():'',variant=String(raw.variant||'Por confirmar').trim();
      if(!product)throw Error('Cada producto seleccionado necesita un nombre.');
      const sourceId=typeof raw.sourceId==='string'?raw.sourceId.trim().slice(0,180):'';
      const nameKey=labelKey(product,variant),named=byName.get(nameKey);
      if(sourceId&&bySource.get(sourceId)===null)throw Error('Más de una oferta tiene el mismo identificador de origen.');
      const existing=sourceId
        ?bySource.get(sourceId)||legacySources.get(sourceId)||(named&&!named.sourceId?named:null)
        :named;
      if(!sourceId&&named===null)throw Error('Hay varias ofertas con ese nombre. Indica una modalidad inequívoca.');
      const unit=['dias','meses','unico','pendiente'].includes(raw.unit)?raw.unit:'pendiente';
      const duration=raw.duration===''||raw.duration==null?null:String(raw.duration);
      const safeUnit=(['dias','meses'].includes(unit)&&!duration)?'pendiente':unit;
      // Configure validates every field before inserting or changing any offer.
      configure(state,'offer',{...raw,id:existing?.id||'',providerId,product,variant,
        sourceId:sourceId||undefined,unit:safeUnit,duration:safeUnit==='pendiente'?'':duration},null,{importedOffer:true});
      const target=existing||state.offers.at(-1);
      indexOne(bySource,target.sourceId,target);
      indexOne(byName,nameKey,target);
      if(existing)updated++;else created++;
    }catch(e){rejected.push({index,message:e.message});}
  }
  if(!created&&!updated)throw Error('No se guardó ninguna oferta. '+(rejected[0]?.message||'Revisa la selección.'));
  return {ok:true,created,updated,rejected};
}
