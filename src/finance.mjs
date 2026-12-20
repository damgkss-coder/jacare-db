import {inventoryTotal} from './inventory.mjs';
import {units,decimal} from './ledger.mjs';
// Reservas virtuales; solo un retiro registrado mueve dinero.
const signed=v=>String(v??'0').startsWith('-')?-units(String(v).slice(1)):units(v??'0');
const max=(a,b)=>a>b?a:b;
export function financialReport(state,operations,manualSalary=0n){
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
  cost+=c;income+=gross;
  if(o.historical)historicalIncome+=gross;else currentIncome+=gross;
  const loan=(state.loans||[]).find(l=>l.id===o.loanId);
  if((loan&&units(loan.outstanding)===0n)||(!o.loanId&&o.costEvidence==='confirmed'))eligible+=p;
  else {pending+=p;if(p<0n)eligible+=p;}
 }
 for(const o of operations){
  if(o.loanSettlementBOB!=null&&afterBaseline(o)){const loan=(state.loans||[]).find(l=>l.id===o.loanId);if(!baseline||loan?.date&&Date.parse(loan.date)>baseline){settlement+=signed(o.loanSettlementBOB);eligible+=signed(o.loanSettlementBOB);}}
  if(afterBaseline(o)&&!reversed.has(o.id)){
    if(o.type==='salary')withdrawn+=units(o.salaryBOB);
    else if(o.type==='budget_expense'&&o.budgetCategory==='salary')withdrawn+=units(o.budgetAmountBOB);
  }
  if(afterBaseline(o)&&!o.historical&&(o.type==='transfer'||o.originalType==='transfer'))expenses+=signed(o.profitUSDT)*units(o.rate)/1000000n;
 }
 eligible+=expenses;
 const profit=income-cost+settlement,base=max(eligible,0n)/10000n*10000n;
 // Redondeo a centavos; el último fondo recibe el resto exacto.
 const salary=(base*40n/100n+5000n)/10000n*10000n,expansion=(base*30n/100n+5000n)/10000n*10000n,warranty=(base*20n/100n+5000n)/10000n*10000n,marketing=base-salary-expansion-warranty;
 const projected=max(profit+expenses,0n)/10000n*10000n;
 const ps=(projected*40n/100n+5000n)/10000n*10000n,pe=(projected*30n/100n+5000n)/10000n*10000n,pg=(projected*20n/100n+5000n)/10000n*10000n;
 return {baselineDate:state.financeBaseline?.date||null,openingWallets:state.financeBaseline?.wallets||[],openingDebts:state.financeBaseline?.debts||[],inventoryBOB:decimal(inventoryTotal(state)),historicalIncomeBOB:decimal(historicalIncome),currentIncomeBOB:decimal(currentIncome),historicalSales:sales.filter(o=>o.historical).length,totalSales:sales.length,projectedSalaryBOB:decimal(ps),projectedExpansionBOB:decimal(pe),projectedWarrantyBOB:decimal(pg),projectedMarketingBOB:decimal(projected-ps-pe-pg),otherResultBOB:decimal(expenses),netResultBOB:decimal(profit+expenses),incomeBOB:decimal(income),costBOB:decimal(cost-settlement),profitBOB:decimal(profit),pendingProfitBOB:decimal(pending),allocationBaseBOB:decimal(base),salaryBOB:decimal(salary),expansionBOB:decimal(expansion),warrantyBOB:decimal(warranty),marketingBOB:decimal(marketing),businessBoxBOB:decimal(cost-settlement+expansion+warranty+marketing),salaryWithdrawnBOB:decimal(withdrawn),manualSalaryWithdrawnBOB:decimal(manualSalary),salaryAvailableBOB:decimal(max(salary-withdrawn-manualSalary,0n)),salaryOverdrawnBOB:decimal(max(withdrawn-salary,0n)),marginPct:income?Number(profit*1000000n/income)/10000:0,loanSettlementBOB:decimal(settlement),unconfirmedCount:sales.filter(o=>o.costEvidence!=='confirmed'&&!o.loanId).length};
}
