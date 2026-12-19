// Precios de planificación en centavos de boliviano, sin aritmética decimal binaria.
export function comboCents(value) {
  if (typeof value !== 'string' || !/^\d{1,6}(?:[.,]\d{1,2})?$/.test(value.trim())) return null;
  const [whole, frac=''] = value.trim().replace(',', '.').split('.');
  return Number(whole)*100 + Number(frac.padEnd(2,'0'));
}
export function comboTotals(items, finalPrice, targetProfit) {
  const amounts=items.map(item=>[comboCents(item.cost),comboCents(item.standalone)]);
  const cost=amounts.length&&amounts.every(row=>row[0]!==null)?amounts.reduce((sum,[c])=>sum+c,0):null;
  const standalone=amounts.length&&amounts.every(row=>row[1]!==null)?amounts.reduce((sum,[,s])=>sum+s,0):null;
  const final=comboCents(finalPrice),target=comboCents(targetProfit);
  const suggested=cost!==null&&target!==null?Math.floor((cost+target)/500)*500:null;
  return {cost,standalone,final,suggested,margin:final===null||cost===null?null:final-cost,
    standaloneMargin:standalone===null||cost===null?null:standalone-cost,
    discount:final===null||standalone===null?null:standalone-final};
}
