import { capital,decimal } from './ledger.mjs';
function signed(s){const text=String(s);return BigInt(text.replace('.',''));}
export function report(state,operations,month=''){
  const rows=operations.filter(o=>!month||o.date.slice(0,7)===month);
  let income=0n,cost=0n,fees=0n,profit=0n;
  const providers=Object.create(null),clients=Object.create(null),months=Object.create(null);
  for(const o of rows){
    if(o.type==='sale'||o.originalType==='sale'){
      const count=o.type==='reversal'?-1:1;
      income+=signed(o.incomeUSDT);cost+=signed(o.costUSDT);fees+=signed(o.feeUSDT);
      const key=o.providerId;providers[key]??={sales:0,profit:0n};providers[key].sales+=count;providers[key].profit+=signed(o.profitUSDT);
      const name=o.client?.name||'Sin cliente';clients[name]??={sales:0,profit:0n};clients[name].sales+=count;clients[name].profit+=signed(o.profitUSDT);
    }else if(o.type==='transfer'||o.originalType==='transfer')fees+=signed(o.feeUSDT||'0.000000');
    profit+=signed(o.profitUSDT);
    const m=o.date.slice(0,7);months[m]??={income:0n,cost:0n,profit:0n};
    months[m].income+=signed(o.incomeUSDT||'0.000000');months[m].cost+=signed(o.costUSDT||'0.000000')+signed(o.feeUSDT||'0.000000');months[m].profit+=signed(o.profitUSDT);
  }
  const convert=groups=>Object.entries(groups).map(([name,x])=>({name,sales:x.sales,profitUSDT:decimal(x.profit)})).sort((a,b)=>Number(b.profitUSDT)-Number(a.profitUSDT));
  return {...capital(state,state.settings.rate),incomeUSDT:decimal(income),costUSDT:decimal(cost),feesUSDT:decimal(fees),profitUSDT:decimal(profit),saleCount:rows.filter(o=>o.type==='sale').length-rows.filter(o=>o.type==='reversal'&&o.originalType==='sale').length,providers:convert(providers),clients:convert(clients),months:Object.entries(months).sort(([a],[b])=>a.localeCompare(b)).map(([month,x])=>({month,income:decimal(x.income),cost:decimal(x.cost),profit:decimal(x.profit)}))};
}
export function csv(operations){
  const cell=v=>'"'+String(v??'').replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';
  return '\ufeff'+[['Fecha','Tipo','Producto','Cliente','Ingreso USDT','Costo USDT','Comisión USDT','Ganancia USDT','Tasa BOB/USDT'],...operations.map(o=>[o.date,o.type,o.product,o.client?.name,o.incomeUSDT,o.costUSDT,o.feeUSDT,o.profitUSDT,o.rate])].map(row=>row.map(cell).join(',')).join('\r\n');
}
