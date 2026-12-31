import {validateRestoredComboPlans} from './combo-plan.mjs';
import {validDate,validateInventory} from './inventory.mjs';
import {validateRenewal} from './renewal.mjs';
import {validateAccounts} from './accounts.mjs';
import { units,decimal } from './ledger.mjs';
export function validateBackup(b){
  const s=b?.state;if(b?.format!=='jacare-v4'||s?.schemaVersion!==4||!Array.isArray(b.operations)||b.operations.length>20000)throw Error('Backup v4 inválido o demasiado grande.');
  for(const key of ['wallets','providers','offers'])if(!Array.isArray(s[key]))throw Error('Faltan registros del backup.');
  validateRestoredComboPlans(s.comboPlans);
  if(!s.settings||!Array.isArray(s.settings.rateHistory)||units(s.settings.rate)<=0n)throw Error('Tasa inválida.');
  if(s.clients!==undefined&&(!Array.isArray(s.clients)||s.clients.length>10000||s.clients.some(c=>typeof c.id!=='string'||typeof c.name!=='string'||typeof c.phone!=='string')))throw Error('Clientes inválidos.');
  validateAccounts(s);
  for(const o of b.operations)if(o?.comboItems!==undefined){
    const rows=o.comboItems;
    if(o.type!=='sale'||!Array.isArray(rows)||rows.length<2||rows.length>10||!validDate(o.saleDate))throw Error('Combo inválido.');
    if(o.resellerRecognition!==undefined){
      const r=o.resellerRecognition;
      if(o.type!=='sale'||o.pricePending||o.costEvidence!=='confirmed'||(o.userId||'admin')!=='admin'||
        !r||!['link','recognize'].includes(r.mode)||!(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.resellerSaleId))||
        r.by!=='admin'||!Number.isFinite(Date.parse(r.at))||recognizedSales.has(r.resellerSaleId)||
        (r.mode==='recognize'&&(!o.historical||o.entries.length||o.idempotencyKey!=='reseller-recognition:'+r.resellerSaleId)))
        throw Error('Conciliación de reventa inválida.');
      recognizedSales.add(r.resellerSaleId);
    }else if(o.idempotencyKey.startsWith('reseller-recognition:'))throw Error('Conciliación de reventa sin referencia.');
    if(o.comboCostBasis!==undefined&&o.comboCostBasis!=='total_bob')throw Error('Tipo de costo de combo inválido.');
    const shared=o.comboCostBasis==='total_bob';
    if(shared&&(o.historical!==true||!Array.isArray(o.entries)||o.entries.length||o.costEvidence!=='confirmed'||
      o.costCurrency!=='BOB'||o.receivedCurrency!=='BOB'||o.unitCost!==null||o.unitPrice!==null||
      !units(o.costBOB)||units(o.costBOB)%10000n!==0n||units(o.cost)!==units(o.costBOB)))throw Error('Costo total de combo inválido.');
    if(shared){
      const net=units(o.received)-units(o.fee);
      if(net<=0n||units(o.incomeBOB)!==net||o.profitBOB!==decimal(net-units(o.costBOB)))throw Error('La ganancia no coincide con el costo total del combo.');
    }
    const slots=new Set();
    const amount=rows.reduce((total,l,i)=>{
      if(!l||l.number!==i+1||typeof l.product!=='string'||!l.product.trim()||l.product.length>300||!s.providers.some(p=>p.id===l.providerId)||!['BOB','USDT','PEN'].includes(l.costCurrency)||!validDate(l.purchasedAt)||l.purchasedAt>o.saleDate||l.expiresAt&&(!validDate(l.expiresAt)||l.expiresAt<o.saleDate))throw Error('Cuenta de combo inválida.');
      if(shared){
        if(l.inventoryId||l.slotNumber!=null||l.providerId!==o.providerId||l.costCurrency!=='BOB'||l.cost!==null||
          l.costBOB!==null||l.costUSDT!==null||l.costEvidence!=='combo_total'||l.alreadyPaid!==true)throw Error('El costo total no admite desglose por cuenta.');
        return total;
      }
      if(!units(l.cost))throw Error('Cuenta de combo inválida.');
      if(l.inventoryId){const link=JSON.stringify([l.inventoryId,l.slotNumber]);if(typeof l.inventoryId!=='string'||!Number.isInteger(l.slotNumber)||l.slotNumber<1||slots.has(link))throw Error('Perfil de combo duplicado o inválido.');slots.add(link);}
      return total+units(l.costBOB);
    },0n);
    if(!shared&&amount!==units(o.costBOB))throw Error('El costo del combo no coincide con sus cuentas.');
  }
  validateInventory(s,b.operations);
  const ids=new Set(),balances=new Map(),bases=new Map();
  const signed=v=>String(v).startsWith('-')?-units(String(v).slice(1)):units(v);
  for(const w of s.wallets){if(typeof w.id!=='string'||ids.has(w.id)||!['BOB','USDT','CREDIT','PEN'].includes(w.currency)||typeof w.name!=='string')throw Error('Billetera inválida.');ids.add(w.id);units(w.balance);if(['CREDIT','PEN'].includes(w.currency))units(w.basisUSDT);balances.set(w.id,0n);bases.set(w.id,0n);}
  const opIds=new Set(),keys=new Set(),recognizedSales=new Set();
  for(const o of b.operations){
    if(typeof o.id!=='string'||typeof o.idempotencyKey!=='string'||opIds.has(o.id)||keys.has(o.idempotencyKey)||!Number.isFinite(Date.parse(o.date))||!['sale','transfer','deposit','withdrawal','reversal','set_balance','loan_receive','loan_repay','loan_draw','loan_refill','inventory_purchase','salary','finance_baseline','supplier_payment','budget_expense'].includes(o.type)||typeof o.fingerprint!=='string'||!Array.isArray(o.entries))throw Error('Operación inválida.');
    validateRenewal(o,s);
    if(o.comboCostBasis!==undefined&&!Array.isArray(o.comboItems))throw Error('Costo de combo sin sus cuentas.');
    if(o.historical&&(o.entries.length||!['sale','reversal','inventory_purchase'].includes(o.type)))throw Error('Venta histórica con movimientos inválidos.');
    opIds.add(o.id);keys.add(o.idempotencyKey);signed(o.profitUSDT);units(o.rate);
    if(o.type==='sale'){for(const k of ['costUSDT','feeUSDT'])units(o[k]);if(o.pricePending){if(!o.historical||o.entries.length||o.loanId||o.comboItems||o.received!=null||o.unitPrice!=null||o.incomeUSDT!=null||o.incomeBOB!=null||o.profitBOB!=null||units(o.feeUSDT)!==0n||units(o.profitUSDT)!==0n)throw Error('Precio pendiente inválido.');}else units(o.incomeUSDT);if(typeof o.client?.name!=='string')throw Error('Cliente inválido.');}
    if(o.type==='budget_expense'){
      const [entry]=o.entries,day=String(o.budgetDate??''),date=new Date(day+'T12:00:00Z');
      const amount=units(o.budgetAmountBOB);
      if(!/^finance-budget-wallet:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(o.idempotencyKey)||
         !['salary','expansion','guarantees','marketing'].includes(o.budgetCategory)||
         !/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(day)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day||
         !amount||amount%10_000n!==0n||signed(o.profitUSDT)!==0n||
         (o.profitBOB!=null&&signed(o.profitBOB)!==0n)||typeof o.note!=='string'||!o.note.trim())
        throw Error('Gasto de presupuesto inválido.');
      if(o.budgetAlreadyIncluded===true){
        if(o.entries.length||['budgetWalletName','budgetWalletCurrency','budgetWalletAmount'].some(k=>Object.hasOwn(o,k))||
           typeof o.budgetPaymentSource!=='string'||o.budgetPaymentSource.length>150||/[\p{Cc}\p{Cf}]/u.test(o.budgetPaymentSource))
          throw Error('Gasto ya pagado con movimiento de billetera inválido.');
      }else{
        const wallet=entry&&s.wallets.find(w=>w.id===entry.walletId),withdrawal=units(o.budgetWalletAmount);
        if(o.budgetAlreadyIncluded!==undefined||o.budgetPaymentSource!==undefined||!wallet||wallet.providerId||wallet.id==='loan-petty'||!['BOB','USDT'].includes(wallet.currency)||
           o.entries.length!==1||entry.currency!==wallet.currency||o.budgetWalletCurrency!==wallet.currency||
           !withdrawal||signed(entry.delta)!==-withdrawal||signed(entry.valueUSDT)>0n||(wallet.currency==='BOB'&&withdrawal!==amount))
          throw Error('Gasto de presupuesto inválido.');
      }
    }
    if(o.type==='supplier_payment'){
      const [entry]=o.entries;
      if(typeof o.resellerSaleId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(o.resellerSaleId)||
         o.idempotencyKey!=='reseller-supplier-payment:'+o.resellerSaleId||o.entries.length!==1||!entry||
         !['BOB','USDT','PEN'].includes(entry.currency)||signed(entry.delta)>=0n||signed(entry.valueUSDT)>0n||
         signed(o.profitUSDT)!==0n||(o.profitBOB!=null&&signed(o.profitBOB)!==0n)||
         o.incomeUSDT!=null||o.costUSDT!=null||o.feeUSDT!=null)throw Error('Pago de distribuidor de reventa inválido.');
    }
    if(o.type==='reversal'){for(const k of ['incomeUSDT','costUSDT','feeUSDT'])if(o[k]!=null)signed(o[k]);if(typeof o.reverses!=='string')throw Error('Anulación inválida.');}
    for(const e of o.entries){const w=s.wallets.find(w=>w.id===e.walletId);if(!w||w.currency!==e.currency)throw Error('Movimiento sin billetera correspondiente.');balances.set(w.id,balances.get(w.id)+signed(e.delta));bases.set(w.id,bases.get(w.id)+signed(e.valueUSDT));}
  }
  const baselines=b.operations.filter(o=>o.type==='finance_baseline');
  if(baselines.length>1||Boolean(s.financeBaseline)!==(baselines.length===1)||(s.financeBaseline&&s.financeBaseline.date!==baselines[0]?.date))throw Error('El punto de inicio de la asesoría no coincide con su registro.');
  for(const w of s.wallets)if(balances.get(w.id)!==units(w.balance)||(['CREDIT','PEN'].includes(w.currency)&&bases.get(w.id)!==units(w.basisUSDT)))throw Error('Los saldos no coinciden con los movimientos del backup.');
  const providerIds=new Set();for(const p of s.providers){
    if(typeof p.id!=='string'||providerIds.has(p.id)||typeof p.name!=='string'||!['prepago','directo_binance','directo_bob','sin_configurar'].includes(p.paymentMode))throw Error('Proveedor inválido.');
    if(units(p.commissionPct)>=units('100'))throw Error('Comisión inválida.');
    const w=s.wallets.find(w=>w.id===p.walletId);
    if(p.paymentMode==='prepago'&&(!w||!['CREDIT','BOB','USDT','PEN'].includes(w.currency)||w.providerId!==p.id))throw Error('Saldo de proveedor inválido.');
    if(p.paymentMode==='directo_binance'&&(!w||w.currency!=='USDT'))throw Error('Método directo inválido.');
    providerIds.add(p.id);
  }
  const offerIds=new Set();for(const o of s.offers){if(typeof o.id!=='string'||offerIds.has(o.id)||typeof o.product!=='string'||!providerIds.has(o.providerId)||!Array.isArray(o.history)||!['BOB','USDT','USD','CREDIT','PEN'].includes(o.currency)||!['meses','dias','unico','pendiente'].includes(o.unit))throw Error('Catálogo inválido.');offerIds.add(o.id);if(o.price!=null)units(o.price);}
  // Reconstruye deuda y uso del capital desde el libro de operaciones.
  const loans=s.loans||[];if(!Array.isArray(loans)||loans.length>10000)throw Error('Préstamos inválidos.');
  const loanIds=new Set();
  for(const l of loans){
    if(typeof l.id!=='string'||loanIds.has(l.id)||typeof l.lender!=='string'||!['BOB','USDT'].includes(l.currency))throw Error('Préstamo inválido.');loanIds.add(l.id);
    const receipt=b.operations.find(o=>o.id===l.id&&o.type==='loan_receive');
    if(!receipt||receipt.currency!==l.currency||units(receipt.amount)!==units(l.principal))throw Error('Principal sin registro de préstamo.');
    const repayments=b.operations.filter(o=>o.type==='loan_repay'&&o.loanId===l.id);
    if(l.pool){
      const related=b.operations.filter(o=>o.loanId===l.id),sum=(type,key='amount')=>related.filter(o=>o.type===type).reduce((n,o)=>n+units(o[key]),0n);
      const paidBox=repayments.filter(o=>o.sourceWalletId==='loan-petty').reduce((n,o)=>n+units(o.amount),0n),paidOutside=repayments.filter(o=>o.sourceWalletId!=='loan-petty').reduce((n,o)=>n+units(o.amount),0n);
      if(l.currency!=='USDT'||l.walletId!=='loan-petty'||sum('loan_draw')!==units(l.drawn)||sum('loan_refill')!==units(l.refilled)||paidBox!==units(l.poolReturned)||paidOutside!==units(l.paidOutside)||units(l.drawn)-units(l.refilled)-paidOutside<0n||units(l.principal)-units(l.drawn)+units(l.refilled)-paidBox<0n)throw Error('Caja chica no coincide con sus movimientos.');
    }
    const paid=repayments.reduce((v,o)=>v+units(o.amount),0n),paidBOB=repayments.reduce((v,o)=>v+units(o.repaymentBOB),0n);
    const used=b.operations.filter(o=>o.type==='sale'&&o.loanId===l.id&&!b.operations.some(r=>r.reverses===o.id)).reduce((v,o)=>v+units(o.cost),0n);
    if(repayments.reduce((v,o)=>v+units(o.repaidUsed??0),0n)!==units(l.repaidUsed??0)||repayments.reduce((v,o)=>v+units(o.repaidUsedBOB??0),0n)!==units(l.repaidUsedBOB??0)||units(l.repaidUsed??0)>used)throw Error('La reposición del préstamo no coincide.');
    if(units(l.principal)-paid!==units(l.outstanding)||paidBOB!==units(l.repaidBOB)||used!==units(l.used)||used>units(l.principal))throw Error('El préstamo no coincide con el historial.');
  }
  for(const o of b.operations){if(o.loanId&&!loanIds.has(o.loanId))throw Error('Préstamo no encontrado.');if(o.type==='salary')units(o.salaryBOB);if(o.costBOB!=null&&o.type==='sale')units(o.costBOB);}
  const petty=s.wallets.find(w=>w.id==='loan-petty');if(petty){const owedInBox=loans.filter(l=>l.pool).reduce((n,l)=>n+units(l.principal)-units(l.drawn)+units(l.refilled)-units(l.poolReturned),0n);if(petty.currency!=='USDT'||units(petty.balance)!==owedInBox)throw Error('El saldo de caja chica no coincide con los préstamos.');}
  const reversed=new Set();for(const o of b.operations.filter(o=>o.type==='reversal')){
    const target=b.operations.find(t=>t.id===o.reverses);if(!target||['reversal','supplier_payment'].includes(target.type)||reversed.has(target.id))throw Error('Referencia de anulación inválida.');
    if(signed(o.profitUSDT)!==-signed(target.profitUSDT))throw Error('Resultado de anulación inválido.');reversed.add(target.id);
  }
}
