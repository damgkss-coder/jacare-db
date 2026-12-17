import {financialReport} from './finance.mjs';
import {units} from './ledger.mjs';

export const FINANCE_BUDGET_PATH='/api/finance-budget';
const categories=['salary','guarantees','marketing'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const businessDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const toBs=micros=>Number(micros)/1_000_000;
class BudgetError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
const bad=m=>{throw new BudgetError(400,m);};

function entryInput(body,today){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['id','category','amountBs','date','purpose'].includes(k)))
    bad('Datos del retiro no válidos.');
  if(typeof body.id!=='string'||!uuid.test(body.id))bad('No se pudo identificar el formulario. Vuelve a abrirlo.');
  if(!categories.includes(body.category))bad('Selecciona Sueldo, Garantías o Marketing.');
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
  return {id:body.id.toLowerCase(),category:body.category,amountCents,date:body.date,purpose};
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
  return new Date(entry.createdAt).getTime()>=new Date(since).getTime();
}

export function financeBudgetView({state,operations,withdrawals}){
  const since=state.financeBaseline?.date;
  const spent=Object.fromEntries(categories.map(k=>[k,0n]));
  for(const entry of withdrawals)if(budgetEntryInPeriod(entry,since))spent[entry.category]+=BigInt(entry.amountCents)*10_000n;
  const finance=financialReport(state,operations,spent.salary);
  const allocations={salary:finance.projectedSalaryBOB,guarantees:finance.projectedWarrantyBOB,marketing:finance.projectedMarketingBOB};
  const cashSalary=units(finance.salaryWithdrawnBOB);
  const budget=Object.fromEntries(categories.map(category=>{
    const allocated=units(allocations[category]),cash=category==='salary'?cashSalary:0n;
    const manual=spent[category],total=cash+manual;
    return [category,{allocatedBs:toBs(allocated),withdrawnBs:toBs(total),availableBs:toBs(allocated-total),
      cashWithdrawnBs:toBs(cash),manualWithdrawnBs:toBs(manual)}];
  }));
  const cashRows=operations.filter(o=>o.type==='salary')
    .map(o=>({id:o.id,category:'salary',amountBs:toBs(units(o.salaryBOB)),date:businessDay.format(new Date(o.date)),
      purpose:o.note||'Retiro de caja registrado en Capital',source:'cash',
      countsTowardBudget:budgetEntryInPeriod({createdAt:o.recordedAt||o.date},since)}));
  return {budget,salaryCashAvailableBs:toBs(units(finance.salaryAvailableBOB)),
    withdrawals:[...withdrawals.map(entry=>budgetEntryView(entry,budgetEntryInPeriod(entry,since))),...cashRows]
      .sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))};
}

export async function financeBudgetApi({store,actor,method,body,send,today}){
  if(actor?.role!=='admin')return send(403,{error:'Esta acción solo la puede hacer el administrador.'});
  try{
    if(method==='GET')return send(200,financeBudgetView(await store.readFinanceBudget()));
    if(method==='POST'){
      const input=entryInput(await body(),today());
      const saved=await store.createBudgetWithdrawal(input,actor);
      return send(200,{withdrawal:budgetEntryView(saved)});
    }
    return send(405,{error:'Método no permitido.'});
  }catch(e){
    if(!(e instanceof BudgetError))throw e;
    return send(e.status,{error:e.message});
  }
}
