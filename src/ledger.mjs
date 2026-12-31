import {prepareRenewal,applyRenewal,reverseRenewal} from './renewal.mjs';
import { normalizeRenewability } from './renewability.mjs';
import {purchaseInventory,prepareProfileSale,inventoryTotal} from './inventory.mjs';
import {financialReport} from './finance.mjs';
import {addSaleAccount} from './account-model.mjs';
import {validateDirectedTransfer,isDirectPurchaseProvider,directBobPurchaseWallet,providerChargePolicies} from './provider-charge-policy.mjs';
import {recordComboSale} from './combo-sale.mjs';
// Motor financiero puro. Seis decimales, aritmética entera y salida serializable.
// El repositorio debe ejecutarlo dentro de una transacción con bloqueo de filas.
const SCALE = 1000000n;
export function units(value) {
  const s = String(value);
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(s)) throw Error('Monto inválido: usa hasta seis decimales, sin comas.');
  const [whole, fraction = ''] = s.split('.');
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, '0'));
}
export function decimal(n) {
  const sign = n < 0n ? '-' : ''; n = n < 0n ? -n : n;
  return sign + (n / SCALE) + '.' + String(n % SCALE).padStart(6, '0');
}
function positive(v) { const n = units(v); if (n === 0n) throw Error('El monto debe ser positivo.'); return n; }
function divide(a, b) { if (b <= 0n) throw Error('Tasa inválida.'); return (a + b / 2n) / b; }
const hasBasis=w=>['CREDIT','PEN'].includes(w.currency);
function valueUSDT(account, amount, rate) {
  if(amount===0n)return 0n;
  if (account.currency === 'USDT') return amount;
  if (account.currency === 'BOB') return divide(amount * SCALE, rate);
  if (hasBasis(account)) {
    const balance = units(account.balance);
    if (!balance || account.basisUSDT == null) throw Error('Registra el costo de adquisición del saldo.');
    return amount === balance ? units(account.basisUSDT) : divide(units(account.basisUSDT) * amount, balance);
  }
  throw Error('Moneda no admitida.');
}
function wallet(state, id) {
  const w = state.wallets.find(w => w.id === id && !w.archived);
  if (!w) throw Error('Método de capital no disponible.');
  return w;
}
function debit(w, amount, rate) {
  const balance = units(w.balance);
  if (amount > balance) throw Error('Saldo insuficiente en ' + w.name);
  const cost = valueUSDT(w, amount, rate);
  w.balance = decimal(balance - amount);
  if (hasBasis(w)) w.basisUSDT = decimal(units(w.basisUSDT) - cost);
  return cost;
}
function credit(w, amount, basis) {
  w.balance = decimal(units(w.balance) + amount);
  if (hasBasis(w)) w.basisUSDT = decimal(units(w.basisUSDT ?? '0') + basis);
}
function text(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 300) throw Error(label + ' requerido.');
  return value.trim();
}
function checkSalaryBudget(state,budgetBOB,manualSalary){
  if(!state.financeBaseline)throw Error('Inicia primero la asesoría desde tus saldos actuales.');
  if((state.loans||[]).some(l=>units(l.outstanding)>0n))throw Error('Liquida primero las deudas pendientes para liberar retiros personales.');
  if(budgetBOB>units(financialReport(state,state.operations,manualSalary??0n).salaryAvailableBOB))throw Error('El retiro supera el sueldo reservado disponible.');
}
// Reintentos con la misma clave no duplican cobros. El servidor añade fecha e ID.
export function applyOperation(original, command, meta) {
  const key = text(meta.idempotencyKey, 'Clave de operación');
  const directedTransfer=command.type==='transfer'&&command.intent!==undefined;
  if(directedTransfer&&!['provider_recharge','buy_usdt'].includes(command.intent))throw Error('Tipo de transferencia no admitido.');
  const includedFee=()=>units(command.fee==null||command.fee===''?'0':command.fee);
  // Las rutas explícitas son reintentables aunque el navegador reorganice campos o normalice decimales.
  const fingerprint=JSON.stringify(directedTransfer?{
    type:'transfer',intent:command.intent,sourceId:command.sourceId,destinationId:command.destinationId,
    sent:decimal(positive(command.sent)),received:decimal(positive(command.received)),fee:decimal(includedFee()),
    rate:decimal(positive(command.rate)),commissionNote:String(command.commissionNote||'').slice(0,500),
  }:command);
  const previous = original.operations.find(op => op.idempotencyKey === key);
  if (previous) {
    if (previous.fingerprint !== fingerprint) throw Error('La clave ya corresponde a otra operación.');
    return { state: original, operation: previous, duplicate: true };
  }
  const state = structuredClone(original), rate = positive(command.type==='budget_expense'?original.settings.rate:command.rate);
  const op = { id: text(meta.id, 'Identificador'), date: meta.date, idempotencyKey: key,
    fingerprint, type: command.type, rate: decimal(rate), entries: [], profitUSDT: '0.000000', ...(meta.userId ? { userId: meta.userId, userName: String(meta.userName || '').slice(0, 100) } : {}) };
  const renewal=command.renewalAccountId!==undefined?prepareRenewal(state,command,meta.businessDate||meta.date.slice(0,10)):null;
  if(renewal)command=renewal.command;
  function entry(w, delta, basis) { op.entries.push({ walletId: w.id, currency: w.currency, delta: decimal(delta), valueUSDT: decimal(basis) }); }
  if(command.type==='inventory_purchase'){
    purchaseInventory(state,command,op,{positive,wallet,debit,entry,rate,divide,text,today:meta.businessDate||meta.date.slice(0,10)});
  } else if(command.type==='finance_baseline'){
    if(state.financeBaseline)throw Error('La asesoría financiera ya tiene un punto de inicio.');
    const opening={date:meta.date,wallets:state.wallets.filter(w=>!w.archived).map(w=>({id:w.id,name:w.name,currency:w.currency,balance:w.balance})),debts:(state.loans||[]).filter(l=>units(l.outstanding)>0n).map(l=>({id:l.id,lender:l.lender,currency:l.currency,outstanding:l.outstanding}))};
    state.financeBaseline=opening;op.financeBaseline=opening;op.note='Punto de partida de asesoría: saldos y deudas actuales';
  } else if (command.type === 'set_balance') {
    let w=wallet(state,command.walletId);
    if(w.id==='loan-petty')throw Error('Registra préstamos o devoluciones para cambiar el saldo de la caja chica.');
    if(units(command.expectedBalance)!==units(w.balance))throw Error('El saldo cambió. Actualiza antes de establecerlo.');
    const next=units(command.amount);
    op.note=text(command.note||'Saldo actual establecido manualmente','Motivo');
    op.previousBalance=w.balance;
    const cygnus=providerChargePolicies(state.providers).get(w.providerId)?.key==='cygnus-stream';
    const migratePEN=cygnus&&w.currency!=='PEN'&&command.currency==='PEN';
    if(w.currency==='CREDIT'||migratePEN){
      if(!['BOB','USDT',...(cygnus?['PEN']:[])].includes(command.currency))throw Error('Selecciona la moneda del saldo actual.');
      const old=w,balance=units(old.balance),basis=valueUSDT(old,balance,rate);
      entry(old,-balance,-basis);old.balance='0.000000';if(hasBasis(old))old.basisUSDT='0.000000';old.archived=true;
      w={id:meta.id+'-wallet',name:old.name,currency:command.currency,balance:'0.000000',...(command.currency==='PEN'?{basisUSDT:'0.000000'}:{}),providerId:old.providerId,archived:false};
      old.migratedTo=w.id;state.wallets.push(w);
      for(const p of state.providers)if(p.walletId===old.id)p.walletId=w.id;
      op.replacesWallet=old.id;
    }
    const delta=next-units(w.balance);
    if(w.currency==='PEN'){
      const nextBasis=units(command.basisUSDT??'');
      if((next===0n)!==(nextBasis===0n))throw Error('Indica el valor en USDT correspondiente al saldo real en soles.');
      const basisDelta=nextBasis-units(w.basisUSDT);w.balance=decimal(next);w.basisUSDT=decimal(nextBasis);entry(w,delta,basisDelta);
    }else{const basis=valueUSDT(w,delta<0n?-delta:delta,rate);w.balance=decimal(next);entry(w,delta,delta<0n?-basis:basis); }
  } else if (command.type === 'sale' && command.items!==undefined) {
    recordComboSale(state,command,op,{units,decimal,rate,positive,wallet,debit,credit,entry,valueUSDT,divide,text,today:meta.businessDate||meta.date.slice(0,10)});
  } else if (command.type === 'sale') {
    const historical=command.historical===true;
    const pricePending=historical&&(command.received==null||command.received==='');
    const saleDate=historical?String(command.saleDate||''):(meta.businessDate||meta.date.slice(0,10));
    if(!/^\d{4}-\d{2}-\d{2}$/.test(saleDate)||!Number.isFinite(Date.parse(saleDate+'T12:00:00Z'))||new Date(saleDate+'T12:00:00Z').toISOString().slice(0,10)!==saleDate||saleDate>(meta.businessDate||meta.date.slice(0,10)))throw Error('Fecha de venta inválida.');
    op.historical=historical;op.saleDate=saleDate;
    const profile=prepareProfileSale(state,command,saleDate);
    if(profile){command={...command,...profile.values};op.inventoryId=profile.batch.id;op.slotNumber=profile.slot.number;}
    if(historical){op.recordedAt=op.date;op.date=saleDate+'T12:00:00.000Z';}
    const p = state.providers.find(p => p.id === command.providerId && !p.archived);
    if (!p) throw Error('Distribuidor no disponible.');
    const directBob=!historical&&!profile&&isDirectPurchaseProvider(p);
    if (!historical&&!profile&&!directBob&&!['prepago', 'directo_binance'].includes(p.paymentMode)) throw Error('Configura la regla de pago del proveedor.');
    const source=historical||profile?{currency:command.costCurrency||'USDT'}:
      directBob?directBobPurchaseWallet(state,p,command.directProviderPayment,command.costCurrency):wallet(state,p.walletId);
    if(renewal&&command.costCurrency!==source.currency)throw Error('La moneda del costo cambió. Actualiza la ficha y el distribuidor.');
    const destination=pricePending?null:wallet(state,command.destinationId);
    if(directBob)op.providerPaymentMode='direct_bob';
    if(!historical&&source.id==='loan-petty')throw Error('Pasa primero el dinero de caja chica a Binance.');
    if(historical&&!['BOB','USDT'].includes(source.currency))throw Error('Moneda de compra inválida.');
    if (!historical && !profile && !directBob && p.paymentMode === 'prepago' && (!['CREDIT','BOB','USDT','PEN'].includes(source.currency) || source.providerId !== p.id)) throw Error('El proveedor requiere su propia cuenta de saldo.');
    if(!historical&&!profile&&!directBob&&providerChargePolicies(state.providers).get(p.id)?.currency==='PEN'&&source.currency!=='PEN')throw Error('Actualiza primero Cygnus a soles en Capital.');
    if(source.currency==='PEN'&&command.costCurrency&&command.costCurrency!=='PEN')throw Error('El costo de Cygnus se registra en soles.');
    if (!historical && !profile && !directBob && p.paymentMode === 'directo_binance' && source.currency !== 'USDT') throw Error('El pago directo requiere una billetera USDT.');
    if(destination?.id==='loan-petty')throw Error('Repón la caja chica desde Capital, no mediante el cobro de una venta.');
    if (destination&&!['BOB', 'USDT'].includes(destination.currency)) throw Error('El cobro debe recibirse en BOB o USDT.');
    const quantity=Number(command.quantity??1);
    if(!Number.isInteger(quantity)||quantity<1||quantity>10000)throw Error('Cantidad inválida: de 1 a 10000 unidades.');
    const cost = positive(command.cost)*BigInt(quantity), received = pricePending?null:positive(command.received)*BigInt(quantity), fee = units(command.fee ?? '0');
    // Precios por unidad; el importe BOB confirmado y los movimientos son totales.
    op.quantity=quantity;op.unitCost=decimal(positive(command.cost));op.unitPrice=pricePending?null:decimal(positive(command.received));
    op.costEvidence=source.currency==='BOB'?'confirmed':command.costEvidence||'commercial';
    if(!['commercial','approximate','confirmed'].includes(op.costEvidence))throw Error('Tipo de costo inválido.');
    if(command.paymentAt){
      const stamp=String(command.paymentAt);
      if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?-04:00$/.test(stamp)||!Number.isFinite(Date.parse(stamp))||Date.parse(stamp)>Date.parse(meta.date)+60000)throw Error('Hora de transferencia inválida (Bolivia).');
      const local=new Date(Date.parse(stamp)-4*3600000).toISOString().slice(0,16);
      if(local!==stamp.slice(0,16))throw Error('Fecha de transferencia inválida.');
      op.paymentAt=stamp;
    }
    if(command.loanId){
      if(historical)throw Error('Las ventas históricas no consumen préstamos actuales.');
      const loan=state.loans?.find(l=>l.id===command.loanId);
      if(!loan||loan.currency!==source.currency||units(loan.outstanding)===0n)throw Error('El préstamo debe estar pendiente y tener la moneda de salida.');
      if(cost>units(loan.outstanding)-units(loan.used)+units(loan.repaidUsed??0))throw Error('El costo supera el principal disponible de ese préstamo.');
      loan.used=decimal(units(loan.used)+cost);op.loanId=loan.id;
    }
    if (pricePending?fee!==0n:fee>=received) throw Error('La comisión debe ser menor que el cobro.');
    op.client = { name: text(command.client?.name, 'Nombre del cliente'), phone: String(command.client?.phone ?? '').trim() };
    if (op.client.phone && !/^\+[1-9]\d{6,14}$/.test(op.client.phone)) throw Error('Usa un teléfono internacional con + y prefijo.');
    op.serviceType=String(command.serviceType||'').slice(0,100);op.product = text(command.product, 'Producto'); op.providerId = p.id;
    if(command.renewability!==undefined)op.renewability=normalizeRenewability(command.renewability);
    op.expiresAt = command.expiresAt || null;
    if (op.expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(op.expiresAt) || !Number.isFinite(Date.parse(op.expiresAt + 'T12:00:00Z')) || new Date(op.expiresAt+'T12:00:00Z').toISOString().slice(0,10)!==op.expiresAt || op.expiresAt < saleDate)) throw Error('Vencimiento inválido.');
    const costUSD = historical||profile?valueUSDT(source,cost,rate):debit(source, cost, rate);
    const incomeUSD=pricePending?null:valueUSDT(destination,received,rate),feeUSD=pricePending?0n:valueUSDT(destination,fee,rate);
    if(!historical){credit(destination, received - fee, incomeUSD - feeUSD);
    if(!profile)entry(source, -cost, -costUSD); entry(destination, received - fee, incomeUSD - feeUSD);}
    const inBOB=pricePending?null:destination.currency==='BOB'?received-fee:divide((received-fee)*rate,SCALE);
    const commercialCostBOB=source.currency==='BOB'?cost:divide(costUSD*rate,SCALE);
    let costBOB=commercialCostBOB;
    if(op.costEvidence!=='commercial'){
      costBOB=source.currency==='BOB'&&(command.costBOB==null||command.costBOB==='')?cost:positive(command.costBOB);
      if(source.currency==='BOB'&&costBOB!==cost)throw Error('El costo BOB debe coincidir con la salida en bolivianos.');
    }
    op.costBOB=decimal(costBOB);op.commercialCostBOB=decimal(commercialCostBOB);
    op.effectiveRate=source.currency==='USDT'?decimal(divide(costBOB*SCALE,cost)):null;
    op.costCurrency=source.currency;
    Object.assign(op,{cost:decimal(cost),fee:decimal(fee),costUSDT:decimal(costUSD),feeUSDT:decimal(feeUSD),accountingCostUSDT:decimal(divide(costBOB*SCALE,rate))});
    if(pricePending)Object.assign(op,{pricePending:true,received:null,receivedCurrency:null,incomeUSDT:null,incomeBOB:null,profitBOB:null,marginPct:null});
    else saveSalePrice(op,{received,currency:destination.currency,incomeUSD,feeUSD,inBOB});
    if(profile){profile.slot.saleId=op.id;profile.slot.clientName=op.client.name;profile.slot.expiresAt=op.expiresAt;}
  } else if (command.type === 'reversal') {
    const target=state.operations.find(o=>o.id===command.targetId);
    if(!target||['reversal','set_balance','loan_receive','loan_repay','loan_draw','loan_refill','salary','supplier_payment'].includes(target.type))throw Error('No se puede anular ese movimiento.');
    if(state.operations.some(o=>o.reverses===target.id))throw Error('El movimiento ya fue anulado.');
    if(target.type==='sale'){
      if(target.renewalAccountId)reverseRenewal(state,target,meta.date);
      else if(state.accounts?.some(a=>a.saleId===target.id&&a.lastRenewalId))throw Error('Anula primero las renovaciones de esta venta.');
    }
    if(target.type==='inventory_purchase'){
      const batch=state.inventory?.find(b=>b.id===target.id);if(!batch||batch.slots.some(s=>s.saleId))throw Error('Primero anula las ventas vinculadas a esta cuenta completa.');batch.cancelled=true;
    }
    if(target.type==='sale'&&target.inventoryId){const batch=state.inventory?.find(b=>b.id===target.inventoryId),slot=batch?.slots.find(s=>s.saleId===target.id);if(!slot)throw Error('No se encontró el perfil de la venta.');slot.saleId=null;delete slot.clientName;delete slot.expiresAt;op.inventoryId=batch.id;op.slotNumber=slot.number;}
    if(target.type==='sale'&&Array.isArray(target.comboItems))for(const item of target.comboItems){
      if(!item.inventoryId)continue;
      const batch=state.inventory?.find(b=>b.id===item.inventoryId),slot=batch?.slots.find(s=>s.number===item.slotNumber&&s.saleId===target.id);
      if(!slot)throw Error('No se encontró el perfil del combo.');
      slot.saleId=null;delete slot.clientName;delete slot.expiresAt;
    }
    if(target.loanId){const loan=state.loans?.find(l=>l.id===target.loanId);if(!loan||units(loan.outstanding)===0n||units(loan.repaidUsed??0)>0n)throw Error('No se anula una venta financiada después de registrar devoluciones. Conserva el historial del préstamo.');loan.used=decimal(units(loan.used)-units(target.cost));}
    const signed=v=>String(v).startsWith('-')?-units(String(v).slice(1)):units(v);
    for(const e of target.entries){
      const w=state.wallets.find(w=>w.id===e.walletId);if(!w)throw Error('No existe el método original.');if(w.migratedTo)throw Error('Este saldo antiguo ya fue actualizado a dinero. Corrige el saldo actual en Capital.');
      const delta=-signed(e.delta),basis=-signed(e.valueUSDT);
      const balance=units(w.balance)+delta;
      if(balance<0n)throw Error('No hay saldo suficiente para anular el movimiento en '+w.name);
      if(hasBasis(w)){
        const nextBasis=units(w.basisUSDT)+basis;
        if(nextBasis<0n)throw Error('No se puede anular: el costo de los créditos ya fue consumido.');
        w.basisUSDT=decimal(nextBasis);
      }
      w.balance=decimal(balance);entry(w,delta,basis);
    }
    op.reverses=target.id;op.originalType=target.type;op.rate=target.rate;op.historical=!!target.historical;
    op.note=text(command.note,'Motivo de anulación');
    for(const key of ['incomeUSDT','costUSDT','feeUSDT','profitUSDT','profitBOB','incomeBOB','costBOB','accountingCostUSDT','exchangeDifferenceUSDT'])if(target[key]!=null)op[key]=decimal(-signed(target[key]));
    if(target.type==='sale'){if(target.pricePending)op.pricePending=true;op.providerId=target.providerId;op.client=target.client;op.product=target.product;op.costEvidence=target.costEvidence;op.loanId=target.loanId;}
  } else if (command.type === 'loan_receive') {
    if(command.toPetty===true){
      if(command.alreadyIncluded===true)throw Error('Para dinero ya incluido selecciona la cuenta donde está registrado.');
      let petty=state.wallets.find(w=>w.id==='loan-petty');
      if(!petty){petty={id:'loan-petty',name:'Caja chica de préstamo',currency:'USDT',balance:'0.000000',archived:false};state.wallets.push(petty);}else petty.archived=false;
      command={...command,walletId:petty.id};
    }
    const w=wallet(state,command.walletId),amount=positive(command.amount);
    if(!['BOB','USDT'].includes(w.currency)||w.providerId)throw Error('Recibe el préstamo en un banco o billetera líquida.');
    if(w.id==='loan-petty'&&command.alreadyIncluded===true)throw Error('El dinero ya incluido debe identificarse en su billetera original.');
    const loan={id:meta.id,lender:text(command.lender,'Nombre del prestamista'),currency:w.currency,principal:decimal(amount),outstanding:decimal(amount),used:'0.000000',repaidUsed:'0.000000',repaidUsedBOB:'0.000000',repaidBOB:'0.000000',walletId:w.id,date:meta.date,note:String(command.note||'').slice(0,300)};
    if(w.id==='loan-petty')Object.assign(loan,{pool:true,drawn:'0.000000',refilled:'0.000000',poolReturned:'0.000000',paidOutside:'0.000000'});
    state.loans??=[];state.loans.push(loan);op.loanId=loan.id;op.amount=loan.principal;op.currency=w.currency;op.alreadyIncluded=command.alreadyIncluded===true;
    if(!op.alreadyIncluded){const basis=valueUSDT(w,amount,rate);credit(w,amount,basis);entry(w,amount,basis);}
    op.note='Préstamo recibido: '+loan.lender;
  } else if (['loan_draw','loan_refill'].includes(command.type)) {
    const loan=state.loans?.find(l=>l.id===command.loanId&&l.pool),amount=positive(command.amount);
    if(!loan||!units(loan.outstanding))throw Error('Selecciona un préstamo activo de caja chica.');
    const petty=wallet(state,'loan-petty'),w=wallet(state,command.walletId),refill=command.type==='loan_refill';
    if(w.providerId||w.id==='loan-petty'||!['BOB','USDT'].includes(w.currency))throw Error('Selecciona una billetera o banco del negocio.');
    const available=units(loan.principal)-units(loan.drawn)+units(loan.refilled)-units(loan.poolReturned);
    const inUse=units(loan.drawn)-units(loan.refilled)-units(loan.paidOutside);
    if(amount>(refill?inUse:available))throw Error(refill?'El importe supera lo que falta reponer en caja chica.':'No queda ese importe de este préstamo en caja chica.');
    if(!refill&&w.currency!=='USDT')throw Error('Presta desde caja chica a una billetera USDT.');
    const cash=refill&&w.currency==='BOB'?positive(command.repaymentBOB):amount;
    // La valoración del movimiento queda congelada; no es una ganancia ni cambia la deuda USDT.
    const valuationRate=refill&&w.currency==='BOB'?divide(cash*SCALE,amount):command.valuationRate?positive(command.valuationRate):rate;
    op.valuationRate=decimal(valuationRate);op.valuationBOB=decimal(refill&&w.currency==='BOB'?cash:divide(amount*valuationRate,SCALE));
    op.valuationSource=refill&&w.currency==='BOB'?'actual_bob':command.valuationRate?'manual_reference':'commercial_reference';
    if(refill){const basis=debit(w,cash,rate);entry(w,-cash,-basis);credit(petty,amount,amount);entry(petty,amount,amount);loan.refilled=decimal(units(loan.refilled)+amount);}
    else{debit(petty,amount,rate);entry(petty,-amount,-amount);credit(w,amount,amount);entry(w,amount,amount);loan.drawn=decimal(units(loan.drawn)+amount);}
    Object.assign(op,{loanId:loan.id,amount:decimal(amount),currency:'USDT',sourceAmount:decimal(cash),sourceCurrency:w.currency,note:refill?'Capital repuesto en caja chica (la deuda con el prestamista continúa)':'Capital prestado desde caja chica al negocio'});
  } else if (command.type === 'loan_repay') {
    const loan=state.loans?.find(l=>l.id===command.loanId),w=wallet(state,command.walletId),amount=positive(command.amount);
    if(!loan||w.providerId||!(w.currency===loan.currency||(loan.currency==='USDT'&&w.currency==='BOB')))throw Error('Selecciona una cuenta en la moneda del préstamo o un banco BOB para devolver USDT.');
    if(amount>units(loan.outstanding))throw Error('La devolución supera la deuda pendiente.');
    const converting=loan.currency==='USDT'&&w.currency==='BOB';
    if(loan.currency==='USDT'&&(!command.repaymentBOB)&&(converting||!loan.pool))throw Error('Indica el importe real pagado en Bs por los USDT devueltos.');
    const paidBOB=loan.currency==='BOB'?amount:loan.pool&&!command.repaymentBOB?divide(amount*rate,SCALE):positive(command.repaymentBOB),cash=converting?paidBOB:amount;
    op.repaymentEvidence=loan.currency==='BOB'||command.repaymentBOB?'confirmed':'commercial';
    if(command.alreadyIncluded===true&&loan.pool)throw Error('Para caja chica registra las devoluciones con movimiento de saldo.');
    if(loan.pool){
      const inBox=units(loan.principal)-units(loan.drawn)+units(loan.refilled)-units(loan.poolReturned),inUse=units(loan.drawn)-units(loan.refilled)-units(loan.paidOutside);
      if(amount>(w.id==='loan-petty'?inBox:inUse))throw Error('Ese importe está en otra parte: devuelve la parte de caja chica desde caja chica y la parte utilizada desde el negocio.');
      const key=w.id==='loan-petty'?'poolReturned':'paidOutside';loan[key]=decimal(units(loan[key])+amount);
    }else if(w.id==='loan-petty')throw Error('Este préstamo se registró en otra cuenta.');
    op.alreadyIncluded=command.alreadyIncluded===true;op.sourceAmount=decimal(cash);op.sourceCurrency=w.currency;op.sourceWalletId=w.id;
    if(!op.alreadyIncluded){const basis=debit(w,cash,rate);entry(w,-cash,-basis);}
    if(converting)op.transferRate=decimal(divide(paidBOB*SCALE,amount));
    const usedPending=units(loan.used)-units(loan.repaidUsed??0),usedPaid=amount<usedPending?amount:usedPending;
    const usedCost=divide(paidBOB*usedPaid,amount);
    loan.repaidUsed=decimal(units(loan.repaidUsed??0)+usedPaid);loan.repaidUsedBOB=decimal(units(loan.repaidUsedBOB??0)+usedCost);
    op.repaidUsed=decimal(usedPaid);op.repaidUsedBOB=decimal(usedCost);
    loan.outstanding=decimal(units(loan.outstanding)-amount);loan.repaidBOB=decimal(units(loan.repaidBOB)+paidBOB);
    op.loanId=loan.id;op.amount=decimal(amount);op.currency=loan.currency;op.repaymentBOB=decimal(paidBOB);op.note='Devolución de principal: '+loan.lender;
    if(units(loan.outstanding)===0n){
      loan.closedAt=meta.date;
      const reversed=new Set(state.operations.filter(o=>o.reverses).map(o=>o.reverses));
      const sales=state.operations.filter(o=>o.type==='sale'&&o.loanId===loan.id&&!reversed.has(o.id));
      const originalCost=sales.reduce((sum,o)=>sum+units(o.costBOB),0n);
      const replacement=units(loan.repaidUsedBOB);
      op.loanSettlementBOB=decimal(originalCost-replacement);op.profitBOB=op.loanSettlementBOB;
      const delta=originalCost-replacement;op.profitUSDT=decimal(delta<0n?-divide(-delta*SCALE,rate):divide(delta*SCALE,rate));
    }
  } else if (command.type === 'salary') {
    const w=wallet(state,command.walletId),amount=positive(command.amount);
    if(w.currency!=='BOB'||w.providerId)throw Error('Registra el retiro personal desde tu banco en BOB.');
    checkSalaryBudget(state,amount,meta.budgetSalaryMicros);
    const basis=debit(w,amount,rate);entry(w,-amount,-basis);op.salaryBOB=decimal(amount);op.note=text(command.note||'Retiro personal','Motivo');
  } else if (directedTransfer) {
    const source=wallet(state,command.sourceId),destination=wallet(state,command.destinationId);
    validateDirectedTransfer(state,command.intent,source,destination);
    const sent=positive(command.sent),received=positive(command.received),declaredFee=includedFee();
    let costUSDT,receivedUSDT,feeUSDT=0n,fee=declaredFee;
    if(command.intent==='provider_recharge'&&destination.currency==='PEN'){
      if(declaredFee!==0n)throw Error('Incluye las comisiones en los USDT enviados.');
      costUSDT=debit(source,sent,rate);receivedUSDT=costUSDT;fee=0n;feeUSDT=0n;
      op.penPerUSDT=decimal(divide(received*SCALE,sent));
    }else if(command.intent==='provider_recharge'){
      if(received>sent)throw Error('El importe recibido por el distribuidor no puede superar el total enviado.');
      fee=sent-received;
      if(declaredFee>fee)throw Error('La comisión indicada supera la diferencia entre el envío y el importe recibido.');
      costUSDT=debit(source,sent,rate);
      receivedUSDT=received;
      feeUSDT=fee;
    }else{
      if(declaredFee>=sent)throw Error('La comisión incluida debe ser menor que el total debitado.');
      const actualRate=divide(sent*SCALE,received);
      if(actualRate<=0n)throw Error('Los importes no producen un tipo de cambio válido.');
      debit(source,sent,actualRate);
      // La tasa efectiva incluye todos los Bs realmente debitados. No fabrica ganancia por redondeo.
      costUSDT=receivedUSDT=received;
      op.rate=op.transferRate=decimal(actualRate);
    }
    credit(destination,received,receivedUSDT);
    entry(source,-sent,-costUSDT);entry(destination,received,receivedUSDT);
    Object.assign(op,{intent:command.intent,feeIncluded:true,sent:decimal(sent),received:decimal(received),
      fee:decimal(fee),feeCurrency:source.currency,feeUSDT:decimal(feeUSDT),exchangeDifferenceUSDT:'0.000000',
      profitUSDT:decimal(receivedUSDT-costUSDT),commissionNote:String(command.commissionNote||'').slice(0,500)});
  } else if (command.type === 'transfer') {
    const source = wallet(state, command.sourceId), destination = wallet(state, command.destinationId);
    if(source.id==='loan-petty'||destination.id==='loan-petty')throw Error('Usa Prestar capital o Devolver capital para mover la caja chica.');
    if (source.id === destination.id) throw Error('El origen y el destino deben ser distintos.');
    if(source.currency==='PEN'||destination.currency==='PEN')throw Error('Para recargar soles usa Recargar en el distribuidor.');
    if (source.currency === 'CREDIT') throw Error('Los créditos no son dinero líquido: no se pueden retirar como una transferencia.');
    const sent = positive(command.sent), received = positive(command.received), fee = units(command.fee ?? '0');
    const cross=source.currency!==destination.currency&&['BOB','USDT'].includes(destination.currency);
    const transferRate=cross?(source.currency==='BOB'?divide(sent*SCALE,received):divide(received*SCALE,sent)):rate;
    if(cross){op.rate=decimal(transferRate);op.transferRate=op.rate;}
    const sentUSD = debit(source, sent, transferRate), feeUSD = fee ? debit(source, fee, transferRate) : 0n;
    // La recarga incorpora su costo pagado, no asigna paridad USD/USDT al crédito.
    const receivedUSD = destination.currency === 'CREDIT'||cross ? sentUSD : valueUSDT(destination, received, rate);
    credit(destination, received, receivedUSD);
    entry(source, -(sent + fee), -(sentUSD + feeUSD)); entry(destination, received, receivedUSD);
    op.feeUSDT = decimal(feeUSD); op.exchangeDifferenceUSDT = decimal(receivedUSD - sentUSD);
    op.profitUSDT = decimal(receivedUSD - sentUSD - feeUSD);
    op.sent=decimal(sent);op.received=decimal(received);op.fee=decimal(fee);
    op.commissionNote=String(command.commissionNote||'').slice(0,500);
  } else if(command.type==='budget_expense'){
    const budgetBOB=positive(command.budgetAmountBOB),note=text(command.note,'Motivo');
    // An explicit, already-paid entry and its matching wallet entry cannot
    // coexist. The idempotency fingerprint handles retrying the same form.
    const undone=new Set(state.operations.filter(o=>o.reverses).map(o=>o.reverses));
    if(state.operations.some(o=>o.type==='budget_expense'&&!undone.has(o.id)&&
      (command.budgetAlreadyIncluded===true||o.budgetAlreadyIncluded===true)&&o.budgetCategory===command.budgetCategory&&
      o.budgetDate===command.budgetDate&&o.budgetAmountBOB===decimal(budgetBOB)&&o.note===note))
      throw Error('Ya existe un gasto de presupuesto con la misma fecha, rubro, importe y motivo.');
    Object.assign(op,{note,budgetCategory:command.budgetCategory,budgetDate:command.budgetDate,budgetAmountBOB:decimal(budgetBOB)});
    if(command.budgetAlreadyIncluded===true){
      // Payment was reconciled before. This record affects only the virtual
      // budget, is included in backups and can be reversed with no entries.
      if(['walletId','walletCurrency','walletAmount'].some(k=>Object.hasOwn(command,k)))throw Error('El gasto ya pagado no puede mover una cuenta de salida.');
      op.budgetAlreadyIncluded=true;op.budgetPaymentSource=String(command.budgetPaymentSource||'');
    }else{
      const w=wallet(state,command.walletId),amount=positive(command.walletAmount);
      if(w.providerId||w.id==='loan-petty'||!['BOB','USDT'].includes(w.currency))throw Error('Selecciona una cuenta líquida del negocio, no un saldo de distribuidor ni caja chica.');
      if(w.currency!==command.walletCurrency)throw Error('La moneda de la cuenta cambió. Actualiza el formulario.');
      // A real budget withdrawal is debited only once, even above confirmed salary.
      const basis=debit(w,amount,rate);entry(w,-amount,-basis);
      if(w.currency==='USDT')op.rate=decimal(divide(budgetBOB*SCALE,amount));
      Object.assign(op,{budgetWalletName:w.name,budgetWalletCurrency:w.currency,budgetWalletAmount:decimal(amount)});
    }
  } else if (['deposit', 'withdrawal'].includes(command.type)) {
    const w = wallet(state, command.walletId), amount = positive(command.amount);
    if(w.id==='loan-petty')throw Error('Usa Registrar préstamo, Prestar capital o Devolver capital para la caja chica.');
    const incoming = command.type === 'deposit';
    if(w.currency==='PEN')throw Error('Usa Recargar o Establecer saldo para el proveedor en soles.');
    if (!incoming && w.currency === 'CREDIT') throw Error('Los créditos no son retirables.');
    const basis = incoming ? (w.currency === 'CREDIT' ? positive(command.basisUSDT) : valueUSDT(w, amount, rate)) : debit(w, amount, rate);
    if (incoming) credit(w, amount, basis);
    entry(w, incoming ? amount : -amount, incoming ? basis : -basis);
    op.note = text(command.note, 'Motivo');
    // Aportes y retiros cambian capital, no ganancias operativas.
  } else throw Error('Tipo de movimiento no admitido.');
  if(op.type==='sale'){
    state.clients??=[];
    const existing=state.clients.find(c=>op.client.phone?c.phone===op.client.phone:c.name.toLowerCase()===op.client.name.toLowerCase());
    if(!existing)state.clients.push({id:meta.id+'-client',...op.client,...(meta.userId?{ownerId:meta.userId}:{})});
  }
  if(renewal)applyRenewal(renewal.account,op,op.saleDate);
  else if(op.type==='sale')addSaleAccount(state,op);
  if(op.type==='reversal'&&op.originalType==='sale')for(const a of state.accounts||[])if(a.saleId===op.reverses)a.cancelled=true;
  state.operations.push(op);
  return { state, operation: op, duplicate: false };
}
function saveSalePrice(op,{received,currency,incomeUSD,feeUSD,inBOB}){
  const costBOB=units(op.costBOB);
  Object.assign(op,{received:decimal(received),receivedCurrency:currency,incomeUSDT:decimal(incomeUSD),incomeBOB:decimal(inBOB),
    profitBOB:decimal(inBOB-costBOB),profitUSDT:decimal(incomeUSD-units(op.accountingCostUSDT)-feeUSD),
    marginPct:inBOB?decimal((inBOB-costBOB)*100n*SCALE/inBOB):null});
}
export function completeHistoricalSalePrice(target,{unitPrice,currency},now){
  if(target?.type!=='sale'||!target.historical||target.entries.length)throw Error('Venta anterior no disponible.');
  if(!['BOB','USDT'].includes(currency))throw Error('Moneda de cobro inválida.');
  const unit=positive(unitPrice),received=unit*BigInt(target.quantity??1),rate=positive(target.rate);
  units(decimal(received));
  if(!target.pricePending){
    if(target.priceCompletedAt&&target.unitPrice===decimal(unit)&&target.receivedCurrency===currency)return {operation:target,duplicate:true};
    throw Error('Esta venta ya tiene un precio registrado.');
  }
  const operation={...target,pricePending:false,unitPrice:decimal(unit),priceCompletedAt:now};
  const incomeUSD=valueUSDT({currency},received,rate),inBOB=currency==='BOB'?received:divide(received*rate,SCALE);
  saveSalePrice(operation,{received,currency,incomeUSD,feeUSD:0n,inBOB});
  return {operation,duplicate:false};
}
export function capital(state, exchangeRate) {
  const rate = positive(exchangeRate); let liquid = 0n, retained = 0n;
  for (const w of state.wallets) {
    if (hasBasis(w)) retained += units(w.basisUSDT ?? '0');
    else if(w.providerId)retained += valueUSDT(w, units(w.balance), rate);
    else liquid += valueUSDT(w, units(w.balance), rate);
  }
  const inventoryBOB=inventoryTotal(state),inventoryUSDT=divide(inventoryBOB*SCALE,rate);
  // Capital monetario: el inventario pendiente se informa aparte.
  const total = liquid + retained;
  return { inventoryBOB:decimal(inventoryBOB),inventoryUSDT:decimal(inventoryUSDT),liquidUSDT: decimal(liquid), retainedUSDT: decimal(retained), totalUSDT: decimal(total), totalBOB: decimal(divide(total * rate, SCALE)) };
}
