import {financialReport} from './finance.mjs';
import {decimal,units} from './ledger.mjs';

export const FINANCE_BUDGET_PATH='/api/finance-budget';
const categories=['salary','expansion','guarantees','marketing'];
export const BUDGET_EXPENSE_KEY_PREFIX='finance-budget-wallet:';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const businessDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const toBs=micros=>Number(micros)/1_000_000;
class BudgetError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
const bad=m=>{throw new BudgetError(400,m);};

function entryInput(body,today){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['id','category','amountBs','date','purpose','walletId','walletCurrency','walletAmount','mode','includedConfirmed','paymentSource'].includes(k)))
    bad('Datos del retiro no válidos.');
  if(typeof body.id!=='string'||!uuid.test(body.id))bad('No se pudo identificar el formulario. Vuelve a abrirlo.');
  if(!categories.includes(body.category))bad('Selecciona un rubro del presupuesto.');
  const amount=(typeof body.amountBs==='string'||typeof body.amountBs==='number')&&/^(0|[1-9][0-9]{0,6})(?:[.,]([0-9]{1,2}))?$/.exec(String(body.amountBs).trim());
  const amountCents=amount&&Number(amount[1])*100+Number((amount[2]||'').padEnd(2,'0'));
  if(!amountCents||amountCents<1)bad('Indica un importe positivo en Bs con hasta dos decimales.');
  if(typeof body.date!=='string'||!/^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.test(body.date))
    bad('Indica la fecha del retiro.');
  const day=new Date(body.date+'T00:00:00.000Z');
  if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==body.date||body.date>today)
    bad('La fecha del retiro debe ser válida y no posterior a hoy.');
  const purpose=typeof body.purpose==='string'?body.purpose.trim():'';
  if(!purpose||purpose.length>200||/[\p{Cc}\p{Cf}]/u.test(purpose))bad('Escribe el motivo del retiro (hasta 200 caracteres).');
  const input={id:body.id.toLowerCase(),category:body.category,amountCents,date:body.date,purpose};
  if(body.mode==='already_paid'){
    if(body.includedConfirmed!==true)bad('Confirma que el pago ya está reflejado en Capital y no se descontará otra vez.');
    if(['walletId','walletCurrency','walletAmount'].some(k=>Object.hasOwn(body,k)))bad('El gasto ya pagado no puede mover una cuenta de salida.');
    const paymentSource=typeof body.paymentSource==='string'?body.paymentSource.trim():'';
    if((body.paymentSource!==undefined&&typeof body.paymentSource!=='string')||paymentSource.length>150||/[\p{Cc}\p{Cf}]/u.test(paymentSource))bad('Indica un origen informativo de hasta 150 caracteres.');
    return {...input,alreadyIncluded:true,paymentSource};
  }
  if(body.mode!==undefined&&body.mode!=='wallet')bad('Modo de registro no válido.');
  if(body.includedConfirmed!==undefined||body.paymentSource!==undefined)bad('Elige gasto ya pagado para registrar un origen informativo.');
  if(typeof body.walletId!=='string'||body.walletId.length>100||!body.walletId||!['BOB','USDT'].includes(body.walletCurrency))bad('Selecciona una cuenta de salida en Bs o USDT.');
  const cash=typeof body.walletAmount==='string'||typeof body.walletAmount==='number'?String(body.walletAmount).trim().replace(',','.') : '';
  if(!/^(0|[1-9][0-9]{0,6})(?:\.[0-9]{1,6})?$/.test(cash)||units(cash)<=0n)bad('Indica un importe positivo en la moneda de la cuenta.');
  if(body.walletCurrency==='BOB'&&units(cash)!==BigInt(amountCents)*10_000n)bad('Si pagaste en Bs, el importe del gasto debe coincidir con la salida de la cuenta.');
  return {...input,walletId:body.walletId,walletCurrency:body.walletCurrency,walletAmount:decimal(units(cash))};
}

export function repeatBudgetWithdrawal(saved,input){
  if(['category','amountCents','date','purpose'].some(k=>saved[k]!==input[k]))
    throw new BudgetError(409,'Ese formulario ya corresponde a otro retiro. Actualiza la lista.');
  return saved;
}
function budgetEntryView(entry,countsTowardBudget){
  return {id:entry.id,category:entry.category,amountBs:entry.amountCents/100,date:entry.date,purpose:entry.purpose,source:'budget',
    ...(countsTowardBudget!==undefined?{countsTowardBudget}:{})};
}
export function budgetEntryInPeriod(entry,since){
  if(!since)return true;
  return new Date(entry.createdAt||entry.recordedAt||entry.date).getTime()>=new Date(since).getTime();
}

const referenceCents=value=>Number.isSafeInteger(value)&&value>=0?value:null;
function resellerBudgetReferences(rows){
  return rows.filter(row=>Number.isSafeInteger(row.retailCents)&&row.retailCents>0&&['reported','confirmed'].includes(row.status)).map(row=>{
    const gross=referenceCents(row.centralSaleCents),cost=referenceCents(row.supplierCostCents);
    const pesos=cents=>cents===null?null:cents/100;
    return {id:row.id,date:row.date,product:row.product||'Venta sin nombre',variant:row.serviceType||'',reseller:row.resellerName||'Revendedor',
      grossBs:pesos(gross),costBs:pesos(cost),marginBs:gross===null||cost===null?null:pesos(gross-cost)};
  }).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
}
export function financeBudgetView({state,operations,withdrawals,resellerReferences=[]},{history=false,resellers=false}={}){
  const since=state.financeBaseline?.date;
  const spent=Object.fromEntries(categories.map(k=>[k,0n]));
  for(const entry of withdrawals)if(budgetEntryInPeriod(entry,since))spent[entry.category]+=BigInt(entry.amountCents)*10_000n;
  const undone=new Set(operations.filter(o=>o.reverses).map(o=>o.reverses));
  const linkedRows=operations.filter(o=>o.type==='budget_expense'&&categories.includes(o.budgetCategory)).map(o=>({
    id:o.id,category:o.budgetCategory,amountBs:toBs(units(o.budgetAmountBOB)),date:o.budgetDate,purpose:o.note,source:o.budgetAlreadyIncluded===true?'included':'linked',
    ...(o.budgetAlreadyIncluded===true?{paymentSource:o.budgetPaymentSource||''}:{walletName:o.budgetWalletName,walletCurrency:o.budgetWalletCurrency,walletAmount:o.budgetWalletAmount}),
    countsTowardBudget:budgetEntryInPeriod(o,since)&&!undone.has(o.id),reversed:undone.has(o.id),
  }));
  const linked=Object.fromEntries(categories.map(k=>[k,0n]));
  const included=Object.fromEntries(categories.map(k=>[k,0n]));
  for(const o of operations)if(o.type==='budget_expense'&&categories.includes(o.budgetCategory)&&!undone.has(o.id)&&budgetEntryInPeriod(o,since))
    (o.budgetAlreadyIncluded===true?included:linked)[o.budgetCategory]+=units(o.budgetAmountBOB);
  const finance=financialReport(state,operations,spent.salary,{budgetHistory:history});
  const allocations={salary:finance.projectedSalaryBOB,expansion:finance.projectedExpansionBOB,guarantees:finance.projectedWarrantyBOB,marketing:finance.projectedMarketingBOB};
  const cashSalary=units(finance.salaryWithdrawnBOB);
  const budget=Object.fromEntries(categories.map(category=>{
    const allocated=units(allocations[category]),cash=category==='salary'?cashSalary:linked[category];
    const manual=spent[category]+included[category],total=cash+manual;
    return [category,{allocatedBs:toBs(allocated),withdrawnBs:toBs(total),availableBs:toBs(allocated-total),
      cashWithdrawnBs:toBs(cash),manualWithdrawnBs:toBs(manual)}];
  }));
  if(finance.recoveryPolicy){
    const allocated=units(finance.projectedRecoveryBOB);
    budget.recovery={allocatedBs:toBs(allocated),withdrawnBs:0,availableBs:toBs(allocated),cashWithdrawnBs:0,manualWithdrawnBs:0};
  }
  const cashRows=operations.filter(o=>o.type==='salary')
    .map(o=>({id:o.id,category:'salary',amountBs:toBs(units(o.salaryBOB)),date:businessDay.format(new Date(o.date)),
      purpose:o.note||'Retiro de caja registrado en Capital',source:'cash',
      countsTowardBudget:budgetEntryInPeriod({createdAt:o.recordedAt||o.date},since)&&!undone.has(o.id),reversed:undone.has(o.id)}));
  return {budget,recoveryPolicy:finance.recoveryPolicy,...(history?{history:finance.budgetHistory}:{}),...(resellers?{resellerReferences:resellerBudgetReferences(resellerReferences)}:{}),salaryCashAvailableBs:toBs(units(finance.salaryAvailableBOB)),
    withdrawals:[...withdrawals.map(entry=>budgetEntryView(entry,budgetEntryInPeriod(entry,since))),...cashRows,...linkedRows]
      .sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))};
}

export async function financeBudgetApi({store,actor,method,body,send,today,history=false,resellers=false}){
  if(actor?.role!=='admin')return send(403,{error:'Esta acción solo la puede hacer el administrador.'});
  try{
    if(method==='GET')return send(200,financeBudgetView(await store.readFinanceBudget({history,resellers}),{history,resellers}));
    if(method==='POST'){
      const input=entryInput(await body(),today());
      const key=BUDGET_EXPENSE_KEY_PREFIX+input.id;
      try{
        const saved=await store.operation({type:'budget_expense',
          ...(input.alreadyIncluded?{budgetAlreadyIncluded:true,budgetPaymentSource:input.paymentSource}:{walletId:input.walletId,walletCurrency:input.walletCurrency,walletAmount:input.walletAmount}),
          budgetAmountBOB:decimal(BigInt(input.amountCents)*10_000n),budgetCategory:input.category,budgetDate:input.date,note:input.purpose},key,actor);
        return send(200,{operationId:saved.id,source:input.alreadyIncluded?'included':'linked'});
      }catch(e){
        if(e.message==='Ya existe un gasto de presupuesto con la misma fecha, rubro, importe y motivo.')throw new BudgetError(409,e.message);
        if(e.message==='La clave ya corresponde a otra operación.'||e.message==='El formulario ya está registrado en otro modo.')throw new BudgetError(409,'Ese formulario ya corresponde a otro gasto. Actualiza la lista.');
        if(/^(Método de capital no disponible|Selecciona una cuenta líquida|La moneda de la cuenta cambió|Saldo insuficiente|Inicia primero la asesoría|Liquida primero las deudas pendientes|El retiro supera el sueldo)/.test(e.message))bad(e.message);
        throw e;
      }
    }
    return send(405,{error:'Método no permitido.'});
  }catch(e){
    if(!(e instanceof BudgetError))throw e;
    return send(e.status,{error:e.message});
  }
}
