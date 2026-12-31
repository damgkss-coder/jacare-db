import {inventoryTotal} from './inventory.mjs';
import {units,decimal} from './ledger.mjs';
// Reservas virtuales; solo un retiro registrado mueve dinero.
const signed=v=>String(v??'0').startsWith('-')?-units(String(v).slice(1)):units(v??'0');
const max=(a,b)=>a>b?a:b;
const budgetShares=(result,prior=null)=>{
 const base=max(result,0n)/10000n*10000n;
 const round=percent=>(base*percent/100n+5000n)/10000n*10000n;
 const salary=round(40n),expansion=round(30n),guarantees=round(20n);
 // Historic salary remains assigned. Split only the positive increase since activation.
 const previous=prior===null?salary:budgetShares(prior).salary;
 const recovery=(max(salary-previous,0n)/2n+5000n)/10000n*10000n;
 return {salary:salary-recovery,expansion,guarantees,marketing:base-salary-expansion-guarantees,...(prior!==null?{recovery}:{})};
};
const businessDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const eventDay=value=>{
 const date=new Date(value||'');
 return Number.isFinite(date.getTime())?businessDay.format(date):'';
};
function projectBudgetHistory(events,policy){
 let total=0n,before=0n,prior=budgetShares(total,policy?0n:null);
 return events.sort((a,b)=>a.when.localeCompare(b.when)||a.order-b.order).map(({delta,when,order,...entry})=>{
  total+=delta;
  if(policy&&Date.parse(when)<policy)before+=delta;
  const next=budgetShares(total,policy?before:null);
  const contributions=Object.fromEntries(Object.keys(next).map(k=>[k,Number(next[k]-prior[k])/1_000_000]));
  prior=next;
  return {...entry,contributions};
 }).reverse();
}
export function financialReport(state,operations,manualSalary=0n,{budgetHistory=false}={}){
 const events=budgetHistory?[]:null;
 const rawPolicy=state.financeRecoveryFrom;
 const splitAt=typeof rawPolicy==='string'&&Number.isFinite(Date.parse(rawPolicy))?Date.parse(rawPolicy):null;
 const isPrior=o=>splitAt!==null&&Date.parse(o.recordedAt||o.date)<splitAt;
 let projectedBefore=0n,eligibleBefore=0n;
 const trace=(o,delta,entry)=>{if(events)events.push({...entry,delta,when:String(o.recordedAt||o.date||''),order:events.length});};

 const reversed=new Set(operations.filter(o=>o.reverses).map(o=>o.reverses));
 const baseline=state.financeBaseline?.date?Date.parse(state.financeBaseline.date):null;
 // Las ventas anteriores se fechan en el día de la venta; para el punto de partida cuenta cuándo se registraron.
 const afterBaseline=o=>baseline===null||Date.parse(o.recordedAt||o.date)>=baseline;
 const sales=operations.filter(o=>o.type==='sale'&&!o.pricePending&&!reversed.has(o.id)&&afterBaseline(o));
 let income=0n,historicalIncome=0n,currentIncome=0n,cost=0n,eligible=0n,pending=0n,withdrawn=0n,settlement=0n,expenses=0n;
 for(const o of sales){
  const c=o.costBOB!=null?units(o.costBOB):units(o.costUSDT)*units(o.rate)/1000000n;
  const p=signed(o.profitBOB??decimal(signed(o.profitUSDT)*units(o.rate)/1000000n));
  const gross=o.incomeBOB!=null?units(o.incomeBOB):c+p;
  cost+=c;income+=gross;if(isPrior(o))projectedBefore+=gross-c;
  trace(o,gross-c,{date:o.saleDate||eventDay(o.date),kind:'sale',product:o.product||'Venta sin nombre',
   variant:o.renewalAccountId?'Renovación'+(o.serviceType?' · '+o.serviceType:''):o.inventoryId?'Perfil':o.serviceType||'',...(o.resellerRecognition?{source:'reseller'}:{}),grossBs:Number(gross)/1_000_000,
   costBs:Number(c)/1_000_000,profitBs:Number(gross-c)/1_000_000,estimated:o.costEvidence!=='confirmed'});
  if(o.historical)historicalIncome+=gross;else currentIncome+=gross;
  const loan=(state.loans||[]).find(l=>l.id===o.loanId);
  if((loan&&units(loan.outstanding)===0n)||(!o.loanId&&o.costEvidence==='confirmed')){eligible+=p;if(isPrior(o))eligibleBefore+=p;}
  else {pending+=p;if(p<0n){eligible+=p;if(isPrior(o))eligibleBefore+=p;}}
 }
 for(const o of operations){
  if(o.loanSettlementBOB!=null&&afterBaseline(o)){const loan=(state.loans||[]).find(l=>l.id===o.loanId);if(!baseline||loan?.date&&Date.parse(loan.date)>baseline){const delta=signed(o.loanSettlementBOB);settlement+=delta;eligible+=delta;if(isPrior(o)){projectedBefore+=delta;eligibleBefore+=delta;}trace(o,delta,{date:eventDay(o.date),kind:'adjustment',product:'Ajuste de préstamo'});}}
  if(afterBaseline(o)&&!reversed.has(o.id)){
    if(o.type==='salary')withdrawn+=units(o.salaryBOB);
    else if(o.type==='budget_expense'&&o.budgetCategory==='salary'){
      if(o.budgetAlreadyIncluded===true)manualSalary+=units(o.budgetAmountBOB);
      else withdrawn+=units(o.budgetAmountBOB);
    }
  }
  if(afterBaseline(o)&&!o.historical&&(o.type==='transfer'||o.originalType==='transfer')){
   const delta=signed(o.profitUSDT)*units(o.rate)/1000000n;
   expenses+=delta;
   if(isPrior(o)){projectedBefore+=delta;eligibleBefore+=delta;}
   trace(o,delta,{date:eventDay(o.date),kind:'adjustment',product:o.type==='transfer'?'Resultado de transferencia':'Anulación de transferencia'});
  }
 }
 eligible+=expenses;
 const profit=income-cost+settlement,base=max(eligible,0n)/10000n*10000n;
 // Redondeo a centavos; el último fondo recibe el resto exacto.
 const {salary,expansion,guarantees:warranty,marketing,recovery=0n}=budgetShares(eligible,splitAt===null?null:eligibleBefore);
 const {salary:ps,expansion:pe,guarantees:pg,marketing:pm,recovery:pr=0n}=budgetShares(profit+expenses,splitAt===null?null:projectedBefore);
 return {...(events?{budgetHistory:projectBudgetHistory(events,splitAt)}:{}),recoveryPolicy:splitAt===null?null:rawPolicy,projectedRecoveryBOB:decimal(pr),recoveryBOB:decimal(recovery),baselineDate:state.financeBaseline?.date||null,openingWallets:state.financeBaseline?.wallets||[],openingDebts:state.financeBaseline?.debts||[],inventoryBOB:decimal(inventoryTotal(state)),historicalIncomeBOB:decimal(historicalIncome),currentIncomeBOB:decimal(currentIncome),historicalSales:sales.filter(o=>o.historical).length,totalSales:sales.length,projectedSalaryBOB:decimal(ps),projectedExpansionBOB:decimal(pe),projectedWarrantyBOB:decimal(pg),projectedMarketingBOB:decimal(pm),otherResultBOB:decimal(expenses),netResultBOB:decimal(profit+expenses),incomeBOB:decimal(income),costBOB:decimal(cost-settlement),profitBOB:decimal(profit),pendingProfitBOB:decimal(pending),allocationBaseBOB:decimal(base),salaryBOB:decimal(salary),expansionBOB:decimal(expansion),warrantyBOB:decimal(warranty),marketingBOB:decimal(marketing),businessBoxBOB:decimal(cost-settlement+expansion+warranty+marketing),salaryWithdrawnBOB:decimal(withdrawn),manualSalaryWithdrawnBOB:decimal(manualSalary),salaryAvailableBOB:decimal(max(salary-withdrawn-manualSalary,0n)),salaryOverdrawnBOB:decimal(max(withdrawn-salary,0n)),marginPct:income?Number(profit*1000000n/income)/10000:0,loanSettlementBOB:decimal(settlement),unconfirmedCount:sales.filter(o=>o.costEvidence!=='confirmed'&&!o.loanId).length};
}
