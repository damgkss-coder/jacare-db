// Fichas operativas: nunca modifican importes ni saldos de la venta.
export function addSaleAccount(state,op){
 state.accounts??=[];
 if(op.type!=='sale'||op.renewalAccountId)return;
 if(Array.isArray(op.comboItems)){
  for(const item of op.comboItems){
   if(state.accounts.some(a=>a.saleId===op.id&&a.comboItem===item.number))continue;
   state.accounts.push({
    id:'account-'+op.id+'-'+item.number,saleId:op.id,comboItem:item.number,comboName:op.product,comboDate:op.saleDate,
    code:'P-'+op.id.replace(/[^a-z0-9]/gi,'').slice(-8).toUpperCase()+'-'+item.number,
    inventoryId:item.inventoryId||'',slotNumber:item.slotNumber||null,providerId:item.providerId,providerName:state.providers.find(p=>p.id===item.providerId)?.name||'',product:item.product,
    username:'',client:{...op.client},purchasedAt:item.purchasedAt,expiresAt:item.expiresAt||'',
    cost:item.cost,currency:item.costCurrency,rate:op.rate,costBOB:item.costBOB,
    ...(op.comboCostBasis==='total_bob'?{comboCostBasis:op.comboCostBasis}:{}),
    accountType:item.inventoryId?'Perfil '+item.slotNumber:item.serviceType||'Por completar',
    archived:false,historical:!!op.historical,createdAt:op.recordedAt||op.date,...(op.userId?{ownerId:op.userId}:{})
   });
  }
  return;
 }
 if(state.accounts.some(a=>a.saleId===op.id))return;
 const source=op.entries?.find(e=>Number(e.delta)<0);
 const currency=op.costCurrency||source?.currency||'USDT';
 state.accounts.push({
  id:'account-'+op.id,saleId:op.id,code:'P-'+op.id.replace(/[^a-z0-9]/gi,'').slice(-8).toUpperCase(),
  inventoryId:op.inventoryId||'',slotNumber:op.slotNumber||null,product:op.product,username:'',client:{...op.client},providerId:op.providerId,
  providerName:(state.providers||[]).find(p=>p.id===op.providerId)?.name||'',
  purchasedAt:op.saleDate||op.date.slice(0,10),expiresAt:op.expiresAt||'',
  cost:op.cost,currency,rate:op.rate,costBOB:op.costBOB||(currency==='BOB'?op.cost:(Number(op.costUSDT)*Number(op.rate)).toFixed(6)),
  accountType:op.inventoryId?'Perfil '+op.slotNumber:op.serviceType||'Por completar',renewability:op.renewability??'unknown',archived:false,historical:!!op.historical,createdAt:op.recordedAt||op.date,...(op.userId?{ownerId:op.userId}:{})
 });
}
export function syncSaleAccounts(state,operations){
 const reversed=new Set(operations.filter(o=>o.type==='reversal').map(o=>o.reverses));
 let count=0;state.accounts??=[];
 for(const op of operations)if(op.type==='sale'&&!reversed.has(op.id)){const before=state.accounts.length;addSaleAccount(state,op);count+=state.accounts.length-before;}
 for(const a of state.accounts)if(reversed.has(a.saleId))a.cancelled=true;
 return count;
}
