import {prepareProfileSale,validDate} from './inventory.mjs';
import {isDirectPurchaseProvider,directBobPurchaseWallet,providerChargePolicies} from './provider-charge-policy.mjs';

export function recordComboSale(state,command,op,h){
 const {units,decimal,rate,positive,wallet,debit,credit,entry,valueUSDT,divide,text,today}=h;
 const fields=new Set(['type','product','client','destinationId','historical','saleDate','rate','received','fee','items','sharedPurchase']);
 const itemFields=new Set(['inventoryId','slotNumber','expiresAt','product','providerId','serviceType','cost','costCurrency','costEvidence','costBOB','alreadyPaid','directProviderPayment']);
 if(Object.keys(command).some(k=>!fields.has(k))||Object.keys(command.client||{}).some(k=>!['name','phone'].includes(k)))throw Error('Campos de combo no admitidos.');
 const historical=command.historical===true,saleDate=historical?command.saleDate:today;
 if(!validDate(saleDate)||saleDate>today)throw Error('Fecha de venta inválida.');
 if(!Array.isArray(command.items)||command.items.length<2||command.items.length>10)throw Error('Incluye de 2 a 10 cuentas en el combo.');
 if((state.accounts?.length||0)+command.items.length>10000)throw Error('Límite de cuentas alcanzado.');
 const client={name:text(command.client?.name,'Nombre del cliente'),phone:String(command.client?.phone??'').trim()};
 if(client.phone&&!/^\+[1-9]\d{6,14}$/.test(client.phone))throw Error('Usa un teléfono internacional con + y prefijo.');
 const product=text(command.product,'Nombre del combo');
 const destination=wallet(state,command.destinationId);
 if(destination.id==='loan-petty'||destination.providerId||!['BOB','USDT'].includes(destination.currency))throw Error('El cobro debe recibirse en un banco o billetera BOB/USDT.');
 const received=positive(command.received),fee=units(command.fee??'0');
 if(fee>=received)throw Error('La comisión debe ser menor que el cobro.');
 const scale=1000000n,d=decimal;
 const shared=Object.hasOwn(command,'sharedPurchase');
 const groupPurchase=command.sharedPurchase;
 let groupProvider;
 if(shared){
  if(!historical||!groupPurchase||typeof groupPurchase!=='object'||Array.isArray(groupPurchase)||
     Object.keys(groupPurchase).some(k=>!['providerId','totalBOB'].includes(k)))throw Error('El costo total compartido solo admite ventas anteriores ya pagadas.');
  groupProvider=state.providers.find(p=>p.id===groupPurchase.providerId&&!p.archived);
  if(!groupProvider)throw Error('Selecciona el proveedor de la compra del combo.');
  if(destination.currency!=='BOB')throw Error('En esta modalidad el cobro y el costo total se registran en Bs.');
 }
 let costBOB=shared?positive(groupPurchase.totalBOB):0n;
 if(shared&&costBOB%10000n!==0n)throw Error('El costo total debe tener hasta dos decimales.');
 let costUSDT=shared?valueUSDT({currency:'BOB'},costBOB,rate):0n,commercialBOB=costBOB;
 const comboItems=command.items.map((raw,index)=>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!itemFields.has(k)))throw Error('Cuenta '+(index+1)+' inválida.');
  try{
   if(shared){
    if(Object.keys(raw).some(k=>!['product','serviceType','expiresAt'].includes(k)))throw Error('No mezcles el costo total con costos por cuenta, saldos o perfiles del inventario.');
    const expiry=raw.expiresAt||'';
    if(expiry&&(!validDate(expiry)||expiry<saleDate))throw Error('Vencimiento inválido.');
    return {number:index+1,product:text(raw.product,'Producto'),providerId:groupProvider.id,serviceType:String(raw.serviceType||'').slice(0,100),
      cost:null,costCurrency:'BOB',costUSDT:null,costBOB:null,costEvidence:'combo_total',purchasedAt:saleDate,expiresAt:expiry,alreadyPaid:true};
   }
   const profile=prepareProfileSale(state,raw,saleDate);
   if(profile?.slot.reserved)throw Error('El perfil está reservado.');
   const item=profile?{...raw,...profile.values}:raw;
   const p=state.providers.find(p=>p.id===item.providerId&&(!p.archived||profile));
   if(!p)throw Error('Selecciona un proveedor disponible.');
   const previous=item.alreadyPaid!==false;
   const manualSource=historical||previous||profile,directBob=!manualSource&&isDirectPurchaseProvider(p);
   if(!manualSource&&!directBob&&!['prepago','directo_binance'].includes(p.paymentMode))throw Error('Configura el pago del proveedor o indica que la compra ya fue pagada.');
   const source=manualSource?{currency:item.costCurrency||'USDT'}:
    directBob?directBobPurchaseWallet(state,p,item.directProviderPayment,item.costCurrency):wallet(state,p.walletId);
   if(manualSource&&!['BOB','USDT'].includes(source.currency))throw Error('Moneda de compra inválida.');
   if(source.id==='loan-petty')throw Error('Pasa primero el dinero de caja chica a Binance.');
   if(!manualSource&&!directBob&&p.paymentMode==='prepago'&&(!['BOB','USDT','PEN'].includes(source.currency)||source.providerId!==p.id))throw Error('El proveedor requiere su propia cuenta de saldo.');
   if(!manualSource&&!directBob&&providerChargePolicies(state.providers).get(p.id)?.currency==='PEN'&&source.currency!=='PEN')throw Error('Actualiza primero Cygnus a soles en Capital.');
   if(!manualSource&&!directBob&&p.paymentMode==='directo_binance'&&source.currency!=='USDT')throw Error('El pago directo requiere una billetera USDT.');
   const expiry=item.expiresAt||'';
   if(expiry&&(!validDate(expiry)||expiry<saleDate))throw Error('Vencimiento inválido.');
   const amount=positive(item.cost),evidence=source.currency==='BOB'?'confirmed':item.costEvidence||'commercial';
   if(!['commercial','approximate','confirmed'].includes(evidence))throw Error('Tipo de costo inválido.');
   const usd=manualSource?valueUSDT(source,amount,rate):debit(source,amount,rate);
   const commercial=source.currency==='BOB'?amount:divide(usd*rate,scale);
   const bob=profile?units(profile.slot.costBOB):evidence==='commercial'||source.currency==='BOB'&&(item.costBOB==null||item.costBOB==='')?commercial:positive(item.costBOB);
   if(source.currency==='BOB'&&bob!==amount)throw Error('El costo BOB debe coincidir con la salida en bolivianos.');
   if(!manualSource)entry(source,-amount,-usd);
   if(profile){profile.slot.saleId=op.id;profile.slot.clientName=client.name;profile.slot.expiresAt=expiry;}
   costUSDT+=usd; costBOB+=bob; commercialBOB+=commercial;
   return {number:index+1,product:text(item.product,'Producto'),providerId:p.id,serviceType:String(item.serviceType||'').slice(0,100),
    cost:d(amount),costCurrency:source.currency,costUSDT:d(usd),costBOB:d(bob),costEvidence:evidence,purchasedAt:profile?.batch.purchasedAt||saleDate,expiresAt:expiry,
    ...(profile?{inventoryId:profile.batch.id,slotNumber:profile.slot.number}:{}),...(directBob?{providerPaymentMode:'direct_bob'}:{}),alreadyPaid:!!(previous||profile||historical)};
  }catch(e){throw Error('Cuenta '+(index+1)+': '+e.message);}
 });
 const incomeUSDT=valueUSDT(destination,received,rate),feeUSDT=valueUSDT(destination,fee,rate);
 const net=received-fee,incomeBOB=destination.currency==='BOB'?net:divide(net*rate,scale),accountingCost=divide(costBOB*scale,rate);
 if(!incomeBOB)throw Error('El cobro es demasiado pequeño.');
 for(const total of [costUSDT,costBOB,commercialBOB,incomeUSDT,incomeBOB,accountingCost])units(d(total));
 if(!historical){credit(destination,net,incomeUSDT-feeUSDT);entry(destination,net,incomeUSDT-feeUSDT);}
 if(historical){op.recordedAt=op.date;op.date=saleDate+'T12:00:00.000Z';}
 const providers=[...new Set(comboItems.map(x=>x.providerId))],evidence=comboItems.map(x=>x.costEvidence);
 Object.assign(op,{product,client,comboItems,historical,saleDate,providerId:providers.length===1?providers[0]:'combo',serviceType:'Combo',quantity:comboItems.length,
  expiresAt:comboItems.map(x=>x.expiresAt).filter(Boolean).sort()[0]||null,costEvidence:evidence.includes('approximate')?'approximate':evidence.includes('commercial')?'commercial':'confirmed',
  received:d(received),receivedCurrency:destination.currency,fee:d(fee),cost:d(costBOB),costCurrency:'BOB',
  ...(shared?{comboCostBasis:'total_bob',unitCost:null,unitPrice:null}:{unitCost:d(divide(costBOB,BigInt(comboItems.length))),unitPrice:d(divide(received,BigInt(comboItems.length)))}),
  incomeBOB:d(incomeBOB),costBOB:d(costBOB),commercialCostBOB:d(commercialBOB),costUSDT:d(costUSDT),accountingCostUSDT:d(accountingCost),incomeUSDT:d(incomeUSDT),feeUSDT:d(feeUSDT),
  profitUSDT:d(incomeUSDT-feeUSDT-accountingCost),profitBOB:d(incomeBOB-costBOB),marginPct:d((incomeBOB-costBOB)*100n*scale/incomeBOB)});
}
