import {financialReport} from './finance.mjs';
import { capital,decimal } from './ledger.mjs';
function signed(s){const text=String(s);return BigInt(text.replace('.',''));}
export function report(state,operations,month='',budgetSalaryMicros=0n){
  const rows=operations.filter(o=>!o.pricePending&&(!month||o.date.slice(0,7)===month));
  let income=0n,cost=0n,fees=0n,profit=0n,profitBOB=0n;
  const providers=Object.create(null),clients=Object.create(null),months=Object.create(null);
  for(const o of rows){
    if(o.type==='sale'||o.originalType==='sale'){
      const count=o.type==='reversal'?-1:1;
      income+=signed(o.incomeUSDT);cost+=signed(o.accountingCostUSDT??o.costUSDT);fees+=signed(o.feeUSDT);
      const key=o.providerId;providers[key]??={sales:0,profit:0n};providers[key].sales+=count;providers[key].profit+=signed(o.profitUSDT);
      const name=o.client?.name||'Sin cliente';clients[name]??={sales:0,profit:0n};clients[name].sales+=count;clients[name].profit+=signed(o.profitUSDT);
    }else if(o.type==='transfer'||o.originalType==='transfer')fees+=signed(o.feeUSDT||'0.000000');
    if(o.loanSettlementBOB!=null)cost-=signed(o.profitUSDT);
    profit+=signed(o.profitUSDT);profitBOB+=o.profitBOB!=null?signed(o.profitBOB):signed(o.profitUSDT)*BigInt(String(o.rate).replace('.',''))/1000000n;
    const m=o.date.slice(0,7);months[m]??={income:0n,cost:0n,profit:0n};
    months[m].income+=signed(o.incomeUSDT||'0.000000');months[m].cost+=signed(o.accountingCostUSDT??o.costUSDT??'0.000000')+signed(o.feeUSDT||'0.000000');if(o.loanSettlementBOB!=null)months[m].cost-=signed(o.profitUSDT);months[m].profit+=signed(o.profitUSDT);
  }
  const renewalIds=new Set(operations.filter(o=>o.type==='sale'&&o.renewalAccountId).map(o=>o.id));
  const renewalCount=rows.filter(o=>renewalIds.has(o.id)).length-rows.filter(o=>o.type==='reversal'&&renewalIds.has(o.reverses)).length;
  const convert=groups=>Object.entries(groups).map(([name,x])=>({name,sales:x.sales,profitUSDT:decimal(x.profit)})).sort((a,b)=>Number(b.profitUSDT)-Number(a.profitUSDT));
  return {finance:financialReport(state,operations,budgetSalaryMicros),...capital(state,state.settings.rate),incomeUSDT:decimal(income),costUSDT:decimal(cost),feesUSDT:decimal(fees),profitUSDT:decimal(profit),profitBOB:decimal(profitBOB),renewalCount,saleCount:rows.filter(o=>o.type==='sale').length-rows.filter(o=>o.type==='reversal'&&o.originalType==='sale').length,providers:convert(providers),clients:convert(clients),months:Object.entries(months).sort(([a],[b])=>a.localeCompare(b)).map(([month,x])=>({month,income:decimal(x.income),cost:decimal(x.cost),profit:decimal(x.profit)}))};
}
export function csv(operations){
  const cell=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';
  return '\ufeff'+[['Fecha','Anterior (sin mover saldos)','Tipo','Producto','Cliente','Ingreso USDT','Costo USDT','Comisión USDT','Ganancia USDT','Tasa comercial BOB/USDT','Cantidad','Costo BOB','Tipo de costo','Tasa efectiva','Ganancia BOB','Hora de transferencia','Préstamo','Estado del precio'],...operations.map(o=>[o.date,o.historical?'Sí':'No',o.renewalAccountId?'renovación':o.type,o.product,o.client?.name,o.incomeUSDT,o.costUSDT,o.feeUSDT,o.profitUSDT,o.rate,o.quantity??1,o.costBOB,o.costEvidence,o.effectiveRate,o.profitBOB,o.paymentAt,o.loanId,o.pricePending?'Pendiente':''])].map(row=>row.map(cell).join(',')).join('\r\n');
}
// Ventas por usuario. Las anulaciones restan al usuario de la venta original; lo anterior al multiusuario cuenta como administrador.
export const emptyUserSalesStats={sales:0,resellerSales:0,legacySales:0,incomeUSDT:'0.000000',incomeBOB:'0.000000',costUSDT:'0.000000',profitUSDT:'0.000000',profitBOB:'0.000000',lastSaleAt:null};
export function userSummaries(operations,month='',resellerRows=[],{activeOnly=false}={}){
  const byId=new Map(operations.map(o=>[o.id,o])),out=Object.create(null);
  const reversed=activeOnly?new Set(operations.filter(o=>o.type==='reversal'&&o.reverses).map(o=>o.reverses)):null;
  const bucket=id=>out[id]??={sales:0,resellerSales:0,legacySales:0,incomeUSDT:0n,incomeBOB:0n,costUSDT:0n,profitUSDT:0n,profitBOB:0n,lastSaleAt:null};
  const latest=(x,at)=>{if(at&&(!x.lastSaleAt||at>x.lastSaleAt))x.lastSaleAt=at;};
  for(const o of operations){
    if(o.pricePending)continue;
    if(!(o.type==='sale'||(o.type==='reversal'&&o.originalType==='sale')))continue;
    if(activeOnly&&(o.type==='reversal'||reversed.has(o.id)))continue;
    if(month&&(activeOnly?(o.saleDate||o.date):o.date).slice(0,7)!==month)continue;
    const target=o.type==='reversal'?byId.get(o.reverses):o,id=target?.userId||'admin';
    const x=bucket(id),count=o.type==='reversal'?-1:1;
    x.sales+=count;x.legacySales+=count;
    x.incomeBOB+=o.incomeBOB!=null?signed(o.incomeBOB):signed(o.incomeUSDT)*signed(o.rate)/1000000n;
    x.incomeUSDT+=signed(o.incomeUSDT);x.costUSDT+=signed(o.accountingCostUSDT??o.costUSDT);x.profitUSDT+=signed(o.profitUSDT);
    x.profitBOB+=o.profitBOB!=null?signed(o.profitBOB):signed(o.profitUSDT)*BigInt(String(o.rate).replace('.',''))/1000000n;
    if(o.type==='sale')latest(x,activeOnly?(o.saleDate||o.date):(o.recordedAt||o.date));
  }
  // La venta del revendedor no es un asiento de Central. No sumar aquí su costo de proveedor ni pagos de Central.
  for(const row of resellerRows){
    if(!row.resellerId||!['reported','confirmed'].includes(row.status)||!Number.isSafeInteger(row.retailCents)||row.retailCents<=0||
       !Number.isSafeInteger(row.wholesaleCents)||row.wholesaleCents<0||typeof row.date!=='string'||(month&&row.date.slice(0,7)!==month))continue;
    const x=bucket(row.resellerId);
    x.sales++;x.resellerSales++;
    x.incomeBOB+=BigInt(row.retailCents)*10000n;
    x.profitBOB+=(BigInt(row.retailCents)-BigInt(row.wholesaleCents))*10000n;
    latest(x,row.date);
  }
  return Object.fromEntries(Object.entries(out).map(([id,x])=>[id,{sales:x.sales,legacySales:x.legacySales,resellerSales:x.resellerSales,
    incomeUSDT:decimal(x.incomeUSDT),incomeBOB:decimal(x.incomeBOB),costUSDT:decimal(x.costUSDT),profitUSDT:decimal(x.profitUSDT),profitBOB:decimal(x.profitBOB),lastSaleAt:x.lastSaleAt}]));
}
