// Fichas operativas: nunca modifican importes ni saldos de la venta.
export function addSaleAccount(state,op){
 state.accounts??=[];
 if(op.type!=='sale'||state.accounts.some(a=>a.saleId===op.id))return;
 const source=op.entries?.find(e=>Number(e.delta)<0);
 const currency=op.costCurrency||source?.currency||'USDT';
 state.accounts.push({
  id:'account-'+op.id,saleId:op.id,code:'P-'+op.id.replace(/[^a-z0-9]/gi,'').slice(-8).toUpperCase(),
  inventoryId:op.inventoryId||'',slotNumber:op.slotNumber||null,product:op.product,username:'',client:{...op.client},providerId:op.providerId,
  purchasedAt:op.saleDate||op.date.slice(0,10),expiresAt:op.expiresAt||'',
  cost:op.cost,currency,rate:op.rate,costBOB:op.costBOB||(currency==='BOB'?op.cost:(Number(op.costUSDT)*Number(op.rate)).toFixed(6)),
  accountType:op.inventoryId?'Perfil '+op.slotNumber:op.serviceType||'Por completar',archived:false,historical:!!op.historical,createdAt:op.recordedAt||op.date,...(op.userId?{ownerId:op.userId}:{})
 });
}
export function syncSaleAccounts(state,operations){
 const reversed=new Set(operations.filter(o=>o.type==='reversal').map(o=>o.reverses));
 let count=0;state.accounts??=[];
 for(const op of operations)if(op.type==='sale'&&!reversed.has(op.id)&&!state.accounts.some(a=>a.saleId===op.id)){addSaleAccount(state,op);count++;}
 for(const a of state.accounts)if(reversed.has(a.saleId))a.cancelled=true;
 return count;
}
