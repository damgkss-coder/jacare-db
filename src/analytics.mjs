import {financialReport} from './finance.mjs';
import { capital,decimal } from './ledger.mjs';
function signed(s){const text=String(s);return BigInt(text.replace('.',''));}
export function report(state,operations,month=''){
  const rows=operations.filter(o=>!o.historical&&(!month||o.date.slice(0,7)===month));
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
  const convert=groups=>Object.entries(groups).map(([name,x])=>({name,sales:x.sales,profitUSDT:decimal(x.profit)})).sort((a,b)=>Number(b.profitUSDT)-Number(a.profitUSDT));
  return {finance:financialReport(state,operations),...capital(state,state.settings.rate),incomeUSDT:decimal(income),costUSDT:decimal(cost),feesUSDT:decimal(fees),profitUSDT:decimal(profit),profitBOB:decimal(profitBOB),saleCount:rows.filter(o=>o.type==='sale').length-rows.filter(o=>o.type==='reversal'&&o.originalType==='sale').length,providers:convert(providers),clients:convert(clients),months:Object.entries(months).sort(([a],[b])=>a.localeCompare(b)).map(([month,x])=>({month,income:decimal(x.income),cost:decimal(x.cost),profit:decimal(x.profit)}))};
}
export function csv(operations){
  const cell=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';
  return '\ufeff'+[['Fecha','Histórica (no afecta resultados)','Tipo','Producto','Cliente','Ingreso USDT','Costo USDT','Comisión USDT','Ganancia USDT','Tasa comercial BOB/USDT','Cantidad','Costo BOB','Tipo de costo','Tasa efectiva','Ganancia BOB','Hora de transferencia','Préstamo'],...operations.map(o=>[o.date,o.historical?'Sí':'No',o.type,o.product,o.client?.name,o.incomeUSDT,o.costUSDT,o.feeUSDT,o.profitUSDT,o.rate,o.quantity??1,o.costBOB,o.costEvidence,o.effectiveRate,o.profitBOB,o.paymentAt,o.loanId])].map(row=>row.map(cell).join(',')).join('\r\n');
}
