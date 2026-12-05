// Proyección pública: el catálogo de proveedores, las operaciones y los costes nunca son listados de la tienda.
import { validDate } from './inventory.mjs';

const currencies = new Set(['BOB','USD','USDT']);
const publicId = /^[a-z0-9][a-z0-9-]{0,79}$/;
const pricePattern = /^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,6})?$/;
const clean = (value, max) => typeof value==='string' ? value.trim().slice(0,max) : '';

export function publicShopCatalog({listings,inventory}={}, date) {
  const found = [], ids = new Set(), stock = new Map();
  for (const batch of validDate(date) && Array.isArray(inventory) ? inventory : []) {
    if (!batch || typeof batch.id!=='string' || batch.cancelled || !validDate(batch.purchasedAt) || !validDate(batch.expiresAt) ||
        date < batch.purchasedAt || date > batch.expiresAt || !Array.isArray(batch.slots)) continue;
    // Las reservas del propietario no están en slots; los perfiles vendidos tampoco cuentan.
    stock.set(batch.id,batch.slots.filter(slot=>slot && !slot.saleId && !slot.reserved).length);
  }
  for (const entry of Array.isArray(listings) ? listings : []) {
    if (found.length>=250) break;
    if (!entry || entry.published!==true || typeof entry.id!=='string' || !publicId.test(entry.id) ||
        ids.has(entry.id) || !['stock','on_request'].includes(entry.mode) || !currencies.has(entry.currency)) continue;
    const name=clean(entry.name,120),price=String(entry.price??'');
    if (!name || !pricePattern.test(price) || Number(price)<=0) continue;
    const batches=Array.isArray(entry.inventoryIds) ? new Set(entry.inventoryIds) : new Set();
    const available=entry.mode==='stock' && [...batches].some(id=>(stock.get(id)||0)>0);
    ids.add(entry.id);
    found.push({id:entry.id,name,category:clean(entry.category,60)||'Otros',variant:clean(entry.variant,90),
      description:clean(entry.description,1000),price,currency:entry.currency,mode:entry.mode,
      availability:entry.mode==='on_request'?'confirmation_required':available?'available':'unavailable'});
  }
  return {listings:found};
}
