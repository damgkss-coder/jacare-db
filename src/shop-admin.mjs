import {randomUUID} from 'node:crypto';
import {isValidRetailPrice,SHOP_PUBLIC_LIMIT,SAFE_SHOP_ID,SHOP_CURRENCIES,shopOfferState} from './shop.mjs';

export const SHOP_DRAFT_LIMIT=5000;
const dateText=(d)=>typeof d==='string'?d.slice(0,32):'';
const str=(value,max,name)=>{
 if(typeof value!=='string'||value.trim().length>max)throw Error(name+' no es válido.');
 return value.trim();
};
function listings(state){
  state.shop??={};state.shop.listings??=[];return state.shop.listings;
}
function activeProviders(state){return (state.providers||[]).filter(p=>!p.archived);}
function linkedOffer(state,id){
  const o=(state.offers||[]).find(x=>x.id===id&&!x.archived);
  return o&&activeProviders(state).some(p=>p.id===o.providerId)?o:null;
}
export function saveShopListing(state,input={}, now=new Date()){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Ficha de tienda inválida.');
  const list=listings(state);
  const existing=input.id?list.find(x=>x.id===input.id):null;
  if(input.id&&!existing)throw Error('La ficha ya no existe.');
  if(!existing&&list.length>=SHOP_DRAFT_LIMIT)throw Error('Se alcanzó el límite de fichas.');
  const name=str(input.name??'',120,'Nombre'), service=str(input.service??'',120,'Servicio');
  if(!name||!service)throw Error('Escribe el servicio y el nombre del plan.');
  const category=str(input.category??'',60,'Categoría')||'Otros';
  const variant=str(input.variant??'',90,'Modalidad');
  const description=str(input.description??'',1000,'Descripción');
  const durationText=str(input.durationText??'',80,'Duración');
  const guarantee=str(input.guarantee??'',150,'Garantía');
  const mode=input.mode,published=input.published===true;
  if(!['stock','on_request'].includes(mode)||!SHOP_CURRENCIES.has(input.currency))throw Error('Selecciona modalidad y moneda válidas.');
  const price=String(input.price??'').trim();
  if((price||published)&&!isValidRetailPrice(price))throw Error('Indica un precio final positivo antes de publicar.');
  if(published&&!variant)throw Error('Indica la modalidad del producto antes de publicar.');
  if(published&&!existing?.published&&list.filter(x=>x.published).length>=SHOP_PUBLIC_LIMIT)
    throw Error('Se alcanzó el límite de '+SHOP_PUBLIC_LIMIT+' planes publicados.');
  let inventoryIds=[],offerId='';
  if(mode==='stock'){
    if(input.inventoryIds!=null&&!Array.isArray(input.inventoryIds))throw Error('Selecciona los lotes de inventario.');
    inventoryIds=[...new Set(input.inventoryIds||[])];
    if(inventoryIds.length>12||inventoryIds.some(id=>typeof id!=='string'||!(state.inventory||[]).some(x=>x.id===id&&!x.cancelled)))
      throw Error('Selecciona lotes existentes sin cancelar.');
    if(published&&!inventoryIds.length)throw Error('Vincula un lote propio antes de publicar.');
    if(published&&list.some(o=>o.id!==existing?.id&&o.published&&o.mode==='stock'&&o.inventoryIds?.some(id=>inventoryIds.includes(id))))
      throw Error('Un lote propio no puede respaldar dos planes publicados a la vez.');
  }else{
    offerId=str(input.offerId??existing?.offerId??'',180,'Oferta de origen');
    if(offerId&&!linkedOffer(state,offerId))throw Error('La oferta o su proveedor no están disponibles.');
    if(published&&!offerId)throw Error('Vincula una oferta del proveedor antes de publicar bajo pedido.');
  }
  if(mode==='on_request'&&offerId&&list.some(x=>x.id!==existing?.id&&x.mode===mode&&x.offerId===offerId))
    throw Error('Ya existe una ficha vinculada a esa oferta.');
  const next={id:existing?.id||randomUUID(),name,service,category,variant,description,durationText,guarantee,
    mode,published,price,currency:input.currency,inventoryIds,offerId,updatedAt:now.toISOString()};
  if(existing)list[list.indexOf(existing)]=next;else list.push(next);
  return {ok:true,id:next.id,published:next.published};
}
export function makeShopDrafts(state,providerId, now=new Date()){
  if(!activeProviders(state).some(p=>p.id===providerId))throw Error('Selecciona un proveedor activo.');
  const list=listings(state),known=new Set(list.filter(x=>x.mode==='on_request').map(x=>x.offerId));
  let created=0,skipped=0;
  for(const offer of state.offers||[]){
    if(offer.archived||offer.providerId!==providerId)continue;
    if(known.has(offer.id)||list.length>=SHOP_DRAFT_LIMIT){skipped++;continue;}
    const name=String(offer.product||'').trim().slice(0,120);
    if(!name){skipped++;continue;}
    list.push({id:randomUUID(),name,service:name,category:String(offer.category||'Otros').slice(0,60),
      variant:'',description:'',durationText:'',guarantee:'',
      mode:'on_request',published:false,price:'',currency:'BOB',
      inventoryIds:[],offerId:offer.id,updatedAt:now.toISOString()});
    known.add(offer.id);created++;
  }
  return {ok:true,created,skipped};
}
export function shopAdminView(state,providerView,{enabled=false,configuredIntegrations=[],now=new Date()}={}){
  const offers=(state.offers||[]).filter(o=>!o.archived);
  const offerById=new Map(offers.map(o=>[o.id,o]));
  const providerById=new Map(providerView.filter(x=>!x.archived).map(x=>[x.id,x]));
  const offerCounts=new Map();for(const o of offers)offerCounts.set(o.providerId,1+(offerCounts.get(o.providerId)||0));
  return {revision:state.revision,enabled,configuredIntegrations,
    providers:[...providerById.values()].map(p=>({id:p.id,name:p.name,offers:offerCounts.get(p.id)||0,
      apiStatus:p.apiConnection?.status||'unlinked',integrationKind:p.apiConnection?.kind||'',integrationId:p.apiConnection?.id||'',observationCount:p.scan?.source==='api'?(p.scan.candidates||[]).length:0})),
    offerOptions:offers.filter(o=>providerById.has(o.providerId)).map(o=>({id:o.id,label:o.product+' · '+(o.variant||'Por confirmar')+' · '+providerById.get(o.providerId).name})),
    inventory:(state.inventory||[]).filter(b=>!b.cancelled).map(b=>({id:b.id,product:b.product||'Lote de inventario',expiresAt:dateText(b.expiresAt)})),
    listings:(state.shop?.listings||[]).map(l=>{
      const offer=offerById.get(l.offerId),provider=offer&&providerById.get(offer.providerId);
      return {...l,providerName:provider?.name||'',supplierState:l.mode==='on_request'?shopOfferState(offer,provider,now):null};
    })
  };
}
// Los respaldos antiguos no tenían tienda. Los nuevos validan forma y límites,
// sin impedir restaurar fichas de ofertas archivadas o guardadas como borrador.
export function validateRestoredShop(shop){
  if(shop===undefined)return;
  if(!shop||!Array.isArray(shop.listings)||shop.listings.length>SHOP_DRAFT_LIMIT)throw Error('Catálogo de tienda inválido.');
  const ids=new Set();let published=0;
  for(const l of shop.listings){
    if(!l||!SAFE_SHOP_ID.test(String(l.id||''))||ids.has(l.id)||typeof l.name!=='string'||
      typeof l.published!=='boolean'||!SHOP_CURRENCIES.has(l.currency)||!['stock','on_request'].includes(l.mode)||
      (l.price!==''&&!isValidRetailPrice(String(l.price))))throw Error('Ficha de tienda inválida en el respaldo.');
    if(l.published&&(!isValidRetailPrice(String(l.price))||++published>SHOP_PUBLIC_LIMIT))throw Error('Ficha publicada inválida en el respaldo.');
    ids.add(l.id);
  }
}
