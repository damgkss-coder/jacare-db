import {units,decimal} from './ledger.mjs';
import {isDirectPurchaseProvider,directBobPurchaseWallet,providerChargePolicies} from './provider-charge-policy.mjs';
export function validDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
function split(total,count){const n=units(total),base=n/BigInt(count),remainder=n%BigInt(count);return Array.from({length:count},(_,i)=>decimal(base+(BigInt(i)<remainder?1n:0n)));}
export function purchaseInventory(state,c,op,h){
 const {positive,wallet,debit,entry,rate,divide,text,today}=h;
 const p=state.providers.find(p=>p.id===c.providerId&&!p.archived);if(!p)throw Error('Selecciona un distribuidor.');
 const total=Number(c.totalSlots),reserved=Number(c.reservedSlots??0);
 if(!Number.isInteger(total)||total<1||total>100||!Number.isInteger(reserved)||reserved<0||reserved>=total)throw Error('Indica de 1 a 100 espacios y deja al menos uno para vender.');
 if(!validDate(c.purchasedAt)||c.purchasedAt>today||!validDate(c.expiresAt)||c.expiresAt<c.purchasedAt)throw Error('Fechas de compra y vencimiento inválidas.');
 const old=c.alreadyIncluded===true,directBob=!old&&isDirectPurchaseProvider(p);
 const w=old?null:directBob?directBobPurchaseWallet(state,p,c.directProviderPayment,c.currency,c.walletId):wallet(state,c.walletId),currency=old?c.currency:w.currency;
 if(!old&&providerChargePolicies(state.providers).get(p.id)?.currency==='PEN')throw Error('Para Cygnus registra la venta directa de la cuenta en soles. La compra de inventario para redistribuir aún no admite PEN.');
 if(directBob)op.providerPaymentMode='direct_bob';
 if(!['BOB','USDT'].includes(currency))throw Error('La compra debe estar en BOB o USDT.');
 if(w?.id==='loan-petty')throw Error('Pasa primero el dinero de caja chica a Binance con Prestar capital.');
 const cost=positive(c.cost),costBOB=currency==='BOB'?cost:c.costEvidence==='commercial'?divide(cost*rate,1000000n):positive(c.costBOB);
 const evidence=currency==='BOB'?'confirmed':c.costEvidence;
 if(!['confirmed','approximate','commercial'].includes(evidence))throw Error('Selecciona el tipo de costo.');
 if(!old){const usd=debit(w,cost,rate);entry(w,-cost,-usd);}
 const count=total-reserved,costs=split(decimal(cost),count),bobs=split(decimal(costBOB),count);
 if(cost<BigInt(count)||costBOB<BigInt(count))throw Error('El importe es demasiado pequeño para dividirlo entre esos espacios.');
 const batch={id:op.id,product:text(c.product,'Producto'),providerId:p.id,purchasedAt:c.purchasedAt,expiresAt:c.expiresAt,totalSlots:total,reservedSlots:reserved,currency,cost:decimal(cost),costBOB:decimal(costBOB),rate:decimal(rate),costEvidence:evidence,alreadyIncluded:old,createdAt:op.date,slots:costs.map((value,i)=>({number:i+1,cost:value,costBOB:bobs[i],saleId:null}))};
 state.inventory??=[];state.inventory.push(batch);
 Object.assign(op,{inventoryId:batch.id,product:batch.product,providerId:p.id,historical:old,purchaseCost:batch.cost,purchaseCostBOB:batch.costBOB,purchaseCurrency:currency,purchasedAt:c.purchasedAt,expiresAt:c.expiresAt,note:old?'Compra anterior: saldos ya actualizados':'Compra de cuenta completa para redistribución'});
}
export function prepareProfileSale(state,c,saleDate){
 if(!c.inventoryId)return null;
 const batch=state.inventory?.find(b=>b.id===c.inventoryId&&!b.cancelled);
 if(!batch)throw Error('Cuenta completa no disponible.');
 if(saleDate<batch.purchasedAt||saleDate>batch.expiresAt)throw Error('La fecha de venta debe estar dentro de la vigencia de la cuenta completa.');
 if(Number(c.quantity??1)!==1)throw Error('Registra un perfil por cliente.');
 if(c.loanId)throw Error('Gestiona los préstamos en Capital; esta cuenta ya tiene su costo registrado.');
 const slot=c.slotNumber?batch.slots.find(s=>s.number===Number(c.slotNumber)&&!s.saleId):batch.slots.find(s=>!s.saleId);
 if(!slot)throw Error('Este perfil ya fue vendido o la cuenta no tiene espacios libres.');
 const expiry=c.expiresAt||batch.expiresAt;
 if(!validDate(expiry)||expiry<saleDate||expiry>batch.expiresAt)throw Error('El perfil no puede vencer después de la cuenta completa.');
 return {batch,slot,values:{providerId:batch.providerId,product:batch.product+' · Perfil '+slot.number,quantity:1,cost:slot.cost,costCurrency:batch.currency,costBOB:slot.costBOB,costEvidence:batch.costEvidence,expiresAt:expiry}};
}
export function inventoryTotal(state){return (state.inventory||[]).filter(b=>!b.cancelled).reduce((sum,b)=>sum+b.slots.filter(s=>!s.saleId).reduce((v,s)=>v+units(s.costBOB),0n),0n);}
export function validateInventory(state,operations){
 if(state.inventory===undefined)return;
 if(!Array.isArray(state.inventory)||state.inventory.length>10000)throw Error('Inventario inválido.');
 const ids=new Set(),assigned=new Set(),opById=new Map(operations.map(o=>[o.id,o])),reversed=new Set(operations.filter(o=>o.reverses).map(o=>o.reverses));
 const key=(saleId,inventoryId,slotNumber)=>JSON.stringify([saleId,inventoryId,slotNumber]);
 for(const b of state.inventory){
  if(typeof b.id!=='string'||ids.has(b.id)||typeof b.product!=='string'||!validDate(b.purchasedAt)||!validDate(b.expiresAt)||b.expiresAt<b.purchasedAt||!['BOB','USDT'].includes(b.currency)||!Number.isInteger(b.totalSlots)||b.totalSlots<1||b.totalSlots>100||!Number.isInteger(b.reservedSlots)||b.reservedSlots<0||b.reservedSlots>=b.totalSlots||!Array.isArray(b.slots)||b.slots.length!==b.totalSlots-b.reservedSlots)throw Error('Cuenta completa inválida.');
  ids.add(b.id);const purchase=opById.get(b.id);
  if(purchase?.type!=='inventory_purchase'||purchase.purchaseCurrency!==b.currency||units(purchase.purchaseCost)!==units(b.cost)||units(purchase.purchaseCostBOB)!==units(b.costBOB)||Boolean(b.cancelled)!==reversed.has(b.id))throw Error('Compra de inventario inconsistente.');
  let total=0n,bob=0n;const numbers=new Set();
  for(const slot of b.slots){
   if(!Number.isInteger(slot.number)||slot.number<1||slot.number>b.slots.length||numbers.has(slot.number))throw Error('Perfil inválido.');numbers.add(slot.number);total+=units(slot.cost);bob+=units(slot.costBOB);
   if(slot.saleId){
    const sale=opById.get(slot.saleId),item=Array.isArray(sale?.comboItems)?sale.comboItems.find(x=>x.inventoryId===b.id&&x.slotNumber===slot.number):sale;
    const link=key(slot.saleId,b.id,slot.number);
    if(sale?.type!=='sale'||!item||item.inventoryId!==b.id||item.slotNumber!==slot.number||reversed.has(sale.id)||assigned.has(link)||units(item.cost)!==units(slot.cost)||units(item.costBOB)!==units(slot.costBOB)||b.cancelled)throw Error('Asignación de perfil inconsistente.');
    assigned.add(link);
   }
  }
  if(total!==units(b.cost)||bob!==units(b.costBOB))throw Error('El costo de los perfiles no coincide con la compra.');
 }
 for(const o of operations.filter(o=>o.type==='sale'&&!reversed.has(o.id)))for(const item of o.comboItems||[o])if(item.inventoryId&&!assigned.has(key(o.id,item.inventoryId,item.slotNumber)))throw Error('Venta sin perfil asignado.');
}
