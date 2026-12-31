// Proyección pública: el catálogo de proveedores, las operaciones y los costes nunca son listados de la tienda.
import { validDate } from './inventory.mjs';

export const SHOP_CURRENCIES = new Set(['BOB','USD','USDT']);
export const SAFE_SHOP_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const SHOP_PUBLIC_LIMIT=250;
const pricePattern = /^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,6})?$/;
const clean = (value, max) => typeof value==='string' ? value.trim().slice(0,max) : '';

export const isValidRetailPrice=value=>typeof value==='string'&&pricePattern.test(value)&&Number(value)>0;
export function shopOfferState(offer,provider,now=new Date()){
  if(!offer||offer.archived||!provider||provider.archived)return 'unknown';
  if(!offer.sourceId||provider.scan?.source!=='api'||provider.scan.checkedAt!==provider.apiConnection?.lastSyncedAt||!['connected','partial'].includes(provider.apiConnection?.status))return 'unknown';
  const at=Date.parse(provider.scan.checkedAt),age=now.getTime()-at;
  if(!Number.isFinite(age)||age<0||age>60*60*1000)return 'stale';
  const candidates=(provider.scan.candidates||[]).filter(c=>c.sourceId===offer.sourceId);
  if(candidates.length!==1)return 'unknown';
  const observed=candidates[0].stock;
  if(observed==null||observed===''||!/^\d+$/.test(String(observed)))return 'unknown';
  return Number(observed)===0?'empty':'observed';
}

export function publicShopCatalog({listings,inventory,offers,providers}={}, date, now=new Date()) {
  const byId=new Map((Array.isArray(offers)?offers:[]).map(o=>[o.id,o]));
  const byProvider=new Map((Array.isArray(providers)?providers:[]).map(p=>[p.id,p]));
  const found = [], ids = new Set(), stock = new Map();
  // Older/restored listings may share a lot despite the current admin validation.
  // Count only uniquely assigned lots; do not advertise the same physical stock twice.
  const publishedStock=Array.isArray(listings)?listings.filter(l=>l&&l.published===true&&l.mode==='stock'&&
    typeof l.id==='string'&&SAFE_SHOP_ID.test(l.id)&&SHOP_CURRENCIES.has(l.currency)&&clean(l.name,120)&&isValidRetailPrice(String(l.price??''))):[];
  const lotOwners=new Map(),conflictedLots=new Set();
  for(const listing of publishedStock)for(const id of new Set(Array.isArray(listing.inventoryIds)?listing.inventoryIds:[])){
    if(lotOwners.has(id)&&lotOwners.get(id)!==listing.id)conflictedLots.add(id);
    else lotOwners.set(id,listing.id);
  }
  for (const batch of validDate(date) && Array.isArray(inventory) ? inventory : []) {
    if (!batch || typeof batch.id!=='string' || conflictedLots.has(batch.id) || batch.cancelled || !validDate(batch.purchasedAt) || !validDate(batch.expiresAt) ||
        date < batch.purchasedAt || date > batch.expiresAt || !Array.isArray(batch.slots)) continue;
    // Las reservas del propietario no están en slots; los perfiles vendidos tampoco cuentan.
    stock.set(batch.id,batch.slots.filter(slot=>slot && !slot.saleId && !slot.reserved).length);
  }
  for (const entry of Array.isArray(listings) ? listings : []) {
    if (found.length>=SHOP_PUBLIC_LIMIT) break;
    if (!entry || entry.published!==true || typeof entry.id!=='string' || !SAFE_SHOP_ID.test(entry.id) ||
        ids.has(entry.id) || !['stock','on_request'].includes(entry.mode) || !SHOP_CURRENCIES.has(entry.currency)) continue;
    const name=clean(entry.name,120),price=String(entry.price??'');
    if (!name || !isValidRetailPrice(price)) continue;
    const batches=Array.isArray(entry.inventoryIds) ? new Set(entry.inventoryIds) : new Set();
    const units=entry.mode==='stock'?[...batches].reduce((sum,id)=>sum+(stock.get(id)||0),0):0;
    const available=entry.mode==='stock' && units>0;
    const offer=entry.offerId&&byId.get(entry.offerId),provider=offer&&byProvider.get(offer.providerId);
    if(entry.mode==='on_request'&&entry.offerId&&(!offer||offer.archived||!provider||provider.archived))continue;
    const supplierState=entry.mode==='on_request'&&entry.offerId?shopOfferState(offer,provider,now):null;
    ids.add(entry.id);
    found.push({id:entry.id,name,category:clean(entry.category,60)||'Otros',variant:clean(entry.variant,90),
      description:clean(entry.description,1000),price,currency:entry.currency,mode:entry.mode,
      availability:entry.mode==='on_request'&&supplierState!=='empty'?'confirmation_required':available?'available':'unavailable',
      ...(entry.mode==='stock'?{units:Math.min(units,20)}:{}),
      ...(entry.service?{service:clean(entry.service,120)}:{}),
      ...(entry.durationText?{durationText:clean(entry.durationText,80)}:{}),
      ...(entry.guarantee?{guarantee:clean(entry.guarantee,150)}:{})});
  }
  return {listings:found};
}
