import {financialReport} from './finance.mjs';
import {addSaleAccount} from './account-model.mjs';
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
function valueUSDT(account, amount, rate) {
  if (account.currency === 'USDT') return amount;
  if (account.currency === 'BOB') return divide(amount * SCALE, rate);
  if (account.currency === 'CREDIT') {
    const balance = units(account.balance);
    if (!balance || account.basisUSDT == null) throw Error('Registra el costo de adquisición de los créditos.');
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
  if (w.currency === 'CREDIT') w.basisUSDT = decimal(units(w.basisUSDT) - cost);
  return cost;
}
function credit(w, amount, basis) {
  w.balance = decimal(units(w.balance) + amount);
  if (w.currency === 'CREDIT') w.basisUSDT = decimal(units(w.basisUSDT ?? '0') + basis);
}
function text(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 300) throw Error(label + ' requerido.');
  return value.trim();
}
// Reintentos con la misma clave no duplican cobros. El servidor añade fecha e ID.
export function applyOperation(original, command, meta) {
  const key = text(meta.idempotencyKey, 'Clave de operación');
  const fingerprint = JSON.stringify(command);
  const previous = original.operations.find(op => op.idempotencyKey === key);
  if (previous) {
    if (previous.fingerprint !== fingerprint) throw Error('La clave ya corresponde a otra operación.');
    return { state: original, operation: previous, duplicate: true };
  }
  const state = structuredClone(original), rate = positive(command.rate);
  const op = { id: text(meta.id, 'Identificador'), date: meta.date, idempotencyKey: key,
    fingerprint, type: command.type, rate: decimal(rate), entries: [], profitUSDT: '0.000000' };
  function entry(w, delta, basis) { op.entries.push({ walletId: w.id, currency: w.currency, delta: decimal(delta), valueUSDT: decimal(basis) }); }
  if (command.type === 'set_balance') {
    let w=wallet(state,command.walletId);
    if(units(command.expectedBalance)!==units(w.balance))throw Error('El saldo cambió. Actualiza antes de establecerlo.');
    const next=units(command.amount);
    op.note=text(command.note||'Saldo actual establecido manualmente','Motivo');
    op.previousBalance=w.balance;
    if(w.currency==='CREDIT'){
      if(!['BOB','USDT'].includes(command.currency))throw Error('Selecciona la moneda del saldo actual.');
      const old=w,balance=units(old.balance),basis=units(old.basisUSDT);
      entry(old,-balance,-basis);old.balance='0.000000';old.basisUSDT='0.000000';old.archived=true;
      w={id:meta.id+'-wallet',name:old.name,currency:command.currency,balance:'0.000000',providerId:old.providerId,archived:false};
      old.migratedTo=w.id;state.wallets.push(w);
      for(const p of state.providers)if(p.walletId===old.id)p.walletId=w.id;
      op.replacesWallet=old.id;
    }
    const delta=next-units(w.balance),basis=valueUSDT(w,delta<0n?-delta:delta,rate);
    w.balance=decimal(next);entry(w,delta,delta<0n?-basis:basis);
  } else if (command.type === 'sale') {
    const historical=command.historical===true;
    const saleDate=historical?String(command.saleDate||''):(meta.businessDate||meta.date.slice(0,10));
    if(!/^\d{4}-\d{2}-\d{2}$/.test(saleDate)||!Number.isFinite(Date.parse(saleDate+'T12:00:00Z'))||new Date(saleDate+'T12:00:00Z').toISOString().slice(0,10)!==saleDate||saleDate>(meta.businessDate||meta.date.slice(0,10)))throw Error('Fecha de venta inválida.');
    op.historical=historical;op.saleDate=saleDate;
    if(historical){op.recordedAt=op.date;op.date=saleDate+'T12:00:00.000Z';}
    const p = state.providers.find(p => p.id === command.providerId && !p.archived);
    if (!p) throw Error('Distribuidor no disponible.');
    if (!historical&&!['prepago', 'directo_binance'].includes(p.paymentMode)) throw Error('Configura la regla de pago del proveedor.');
    const source = historical?{currency:command.costCurrency||'USDT'}:wallet(state, p.walletId), destination = wallet(state, command.destinationId);
    if(historical&&!['BOB','USDT'].includes(source.currency))throw Error('Moneda de compra inválida.');
    if (!historical && p.paymentMode === 'prepago' && (!['CREDIT','BOB','USDT'].includes(source.currency) || source.providerId !== p.id)) throw Error('El proveedor requiere su propia cuenta de saldo.');
    if (!historical && p.paymentMode === 'directo_binance' && source.currency !== 'USDT') throw Error('El pago directo requiere una billetera USDT.');
    if (!['BOB', 'USDT'].includes(destination.currency)) throw Error('El cobro debe recibirse en BOB o USDT.');
    const quantity=Number(command.quantity??1);
    if(!Number.isInteger(quantity)||quantity<1||quantity>10000)throw Error('Cantidad inválida: de 1 a 10000 unidades.');
    const cost = positive(command.cost)*BigInt(quantity), received = positive(command.received)*BigInt(quantity), fee = units(command.fee ?? '0');
    // Precios por unidad; el importe BOB confirmado y los movimientos son totales.
    op.quantity=quantity;op.unitCost=decimal(positive(command.cost));op.unitPrice=decimal(positive(command.received));
    op.costEvidence=command.costEvidence||'commercial';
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
    if (fee >= received) throw Error('La comisión debe ser menor que el cobro.');
    op.client = { name: text(command.client?.name, 'Nombre del cliente'), phone: String(command.client?.phone ?? '').trim() };
    if (op.client.phone && !/^\+[1-9]\d{6,14}$/.test(op.client.phone)) throw Error('Usa un teléfono internacional con + y prefijo.');
    op.product = text(command.product, 'Producto'); op.providerId = p.id;
    op.expiresAt = command.expiresAt || null;
    if (op.expiresAt && (!/^\d{4}-\d{2}-\d{2}$/.test(op.expiresAt) || !Number.isFinite(Date.parse(op.expiresAt + 'T12:00:00Z')) || new Date(op.expiresAt+'T12:00:00Z').toISOString().slice(0,10)!==op.expiresAt || op.expiresAt < saleDate)) throw Error('Vencimiento inválido.');
    const costUSD = historical?valueUSDT(source,cost,rate):debit(source, cost, rate), incomeUSD = valueUSDT(destination, received, rate), feeUSD = valueUSDT(destination, fee, rate);
    if(!historical){credit(destination, received - fee, incomeUSD - feeUSD);
    entry(source, -cost, -costUSD); entry(destination, received - fee, incomeUSD - feeUSD);}
    const inBOB=destination.currency==='BOB'?received-fee:divide((received-fee)*rate,SCALE);
    const commercialCostBOB=source.currency==='BOB'?cost:divide(costUSD*rate,SCALE);
    let costBOB=commercialCostBOB;
    if(op.costEvidence!=='commercial'){
      costBOB=positive(command.costBOB);
      if(source.currency==='BOB'&&costBOB!==cost)throw Error('El costo BOB debe coincidir con la salida en bolivianos.');
    }
    op.costBOB=decimal(costBOB);op.incomeBOB=decimal(inBOB);op.commercialCostBOB=decimal(commercialCostBOB);
    op.effectiveRate=source.currency==='USDT'?decimal(divide(costBOB*SCALE,cost)):null;
    op.marginPct=decimal((inBOB-costBOB)*100n*SCALE/inBOB);
    op.profitBOB=decimal(inBOB-costBOB);op.costCurrency=source.currency;op.receivedCurrency=destination.currency;
    Object.assign(op, { cost: decimal(cost), received: decimal(received), fee: decimal(fee), costUSDT: decimal(costUSD), incomeUSDT: decimal(incomeUSD), feeUSDT: decimal(feeUSD), profitUSDT: decimal(incomeUSD - costUSD - feeUSD) });
    // Resultado con costo explícito; los saldos conservan la moneda realmente movida.
    op.accountingCostUSDT=decimal(divide(costBOB*SCALE,rate));
    op.profitUSDT=decimal(incomeUSD-units(op.accountingCostUSDT)-feeUSD);
  } else if (command.type === 'reversal') {
    const target=state.operations.find(o=>o.id===command.targetId);
    if(!target||['reversal','set_balance','loan_receive','loan_repay','salary'].includes(target.type))throw Error('No se puede anular ese movimiento.');
    if(state.operations.some(o=>o.reverses===target.id))throw Error('El movimiento ya fue anulado.');
    if(target.loanId){const loan=state.loans?.find(l=>l.id===target.loanId);if(!loan||units(loan.outstanding)===0n||units(loan.repaidUsed??0)>0n)throw Error('No se anula una venta financiada después de registrar devoluciones. Conserva el historial del préstamo.');loan.used=decimal(units(loan.used)-units(target.cost));}
    const signed=v=>String(v).startsWith('-')?-units(String(v).slice(1)):units(v);
    for(const e of target.entries){
      const w=state.wallets.find(w=>w.id===e.walletId);if(!w)throw Error('No existe el método original.');if(w.migratedTo)throw Error('Este saldo antiguo ya fue actualizado a dinero. Corrige el saldo actual en Capital.');
      const delta=-signed(e.delta),basis=-signed(e.valueUSDT);
      const balance=units(w.balance)+delta;
      if(balance<0n)throw Error('No hay saldo suficiente para anular el movimiento en '+w.name);
      if(w.currency==='CREDIT'){
        const nextBasis=units(w.basisUSDT)+basis;
        if(nextBasis<0n)throw Error('No se puede anular: el costo de los créditos ya fue consumido.');
        w.basisUSDT=decimal(nextBasis);
      }
      w.balance=decimal(balance);entry(w,delta,basis);
    }
    op.reverses=target.id;op.originalType=target.type;op.rate=target.rate;op.historical=!!target.historical;
    op.note=text(command.note,'Motivo de anulación');
    for(const key of ['incomeUSDT','costUSDT','feeUSDT','profitUSDT','profitBOB','incomeBOB','costBOB','accountingCostUSDT','exchangeDifferenceUSDT'])if(target[key]!=null)op[key]=decimal(-signed(target[key]));
    if(target.type==='sale'){op.providerId=target.providerId;op.client=target.client;op.product=target.product;op.costEvidence=target.costEvidence;op.loanId=target.loanId;}
  } else if (command.type === 'loan_receive') {
    const w=wallet(state,command.walletId),amount=positive(command.amount);
    if(!['BOB','USDT'].includes(w.currency)||w.providerId)throw Error('Recibe el préstamo en un banco o billetera líquida.');
    const loan={id:meta.id,lender:text(command.lender,'Nombre del prestamista'),currency:w.currency,principal:decimal(amount),outstanding:decimal(amount),used:'0.000000',repaidUsed:'0.000000',repaidUsedBOB:'0.000000',repaidBOB:'0.000000',walletId:w.id,date:meta.date,note:String(command.note||'').slice(0,300)};
    state.loans??=[];state.loans.push(loan);op.loanId=loan.id;op.amount=loan.principal;op.currency=w.currency;op.alreadyIncluded=command.alreadyIncluded===true;
    if(!op.alreadyIncluded){const basis=valueUSDT(w,amount,rate);credit(w,amount,basis);entry(w,amount,basis);}
    op.note='Préstamo recibido: '+loan.lender;
  } else if (command.type === 'loan_repay') {
    const loan=state.loans?.find(l=>l.id===command.loanId),w=wallet(state,command.walletId),amount=positive(command.amount);
    if(!loan||w.currency!==loan.currency||w.providerId)throw Error('Devuelve el préstamo desde una cuenta líquida de la misma moneda.');
    if(amount>units(loan.outstanding))throw Error('La devolución supera la deuda pendiente.');
    const paidBOB=w.currency==='BOB'?amount:positive(command.repaymentBOB);
    const basis=debit(w,amount,rate);entry(w,-amount,-basis);
    const usedPending=units(loan.used)-units(loan.repaidUsed??0),usedPaid=amount<usedPending?amount:usedPending;
    const usedCost=divide(paidBOB*usedPaid,amount);
    loan.repaidUsed=decimal(units(loan.repaidUsed??0)+usedPaid);loan.repaidUsedBOB=decimal(units(loan.repaidUsedBOB??0)+usedCost);
    op.repaidUsed=decimal(usedPaid);op.repaidUsedBOB=decimal(usedCost);
    loan.outstanding=decimal(units(loan.outstanding)-amount);loan.repaidBOB=decimal(units(loan.repaidBOB)+paidBOB);
    op.loanId=loan.id;op.amount=decimal(amount);op.currency=w.currency;op.repaymentBOB=decimal(paidBOB);op.note='Devolución de principal: '+loan.lender;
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
    const r=financialReport(state,state.operations),w=wallet(state,command.walletId),amount=positive(command.amount);
    if(w.currency!=='BOB'||w.providerId)throw Error('Registra el retiro personal desde tu banco en BOB.');
    if((state.loans||[]).some(l=>units(l.outstanding)>0n))throw Error('Liquida primero las deudas pendientes para liberar retiros personales.');
    if(amount>units(r.salaryAvailableBOB))throw Error('El retiro supera el sueldo reservado disponible.');
    const basis=debit(w,amount,rate);entry(w,-amount,-basis);op.salaryBOB=decimal(amount);op.note=text(command.note||'Retiro personal','Motivo');
  } else if (command.type === 'transfer') {
    const source = wallet(state, command.sourceId), destination = wallet(state, command.destinationId);
    if (source.id === destination.id) throw Error('El origen y el destino deben ser distintos.');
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
  } else if (['deposit', 'withdrawal'].includes(command.type)) {
    const w = wallet(state, command.walletId), amount = positive(command.amount);
    const incoming = command.type === 'deposit';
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
    if(!existing)state.clients.push({id:meta.id+'-client',...op.client});
  }
  if(op.type==='sale')addSaleAccount(state,op);
  if(op.type==='reversal'&&op.originalType==='sale')for(const a of state.accounts||[])if(a.saleId===op.reverses)a.cancelled=true;
  state.operations.push(op);
  return { state, operation: op, duplicate: false };
}
export function capital(state, exchangeRate) {
  const rate = positive(exchangeRate); let liquid = 0n, retained = 0n;
  for (const w of state.wallets) {
    if (w.currency === 'CREDIT') retained += units(w.basisUSDT ?? '0');
    else if(w.providerId)retained += valueUSDT(w, units(w.balance), rate);
    else liquid += valueUSDT(w, units(w.balance), rate);
  }
  const total = liquid + retained;
  return { liquidUSDT: decimal(liquid), retainedUSDT: decimal(retained), totalUSDT: decimal(total), totalBOB: decimal(divide(total * rate, SCALE)) };
}
