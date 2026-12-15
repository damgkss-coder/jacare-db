// Pure policy for synthetic orders. No integrations, I/O, reservations, or balance writes.
const currencies=new Set(['BOB','USD','USDT']);
const key=x=>typeof x==='string'&&/^[a-zA-Z0-9._:-]{1,100}$/.test(x);
function units(amount){
  if(typeof amount!=='string'||!/^\d{1,10}(?:\.\d{1,6})?$/.test(amount))return null;
  const [whole,fraction='']=amount.split('.');
  return BigInt(whole)*1_000_000n+BigInt(fraction.padEnd(6,'0'));
}
const deny=reason=>({mode:'simulation',eligible:false,reason,externalOrders:0});
export function simulatePortalPurchase({order,payment,offer,policy,ledger},now=Date.now()){
  if(!Number.isFinite(now)||policy?.simulationEnabled!==true)return deny('disabled');
  if(!key(order?.id)||!key(order?.variantId)||order.quantity!==1||!currencies.has(order.currency))return deny('invalid_order');
  if(!(ledger?.orderIds instanceof Set)||!(ledger?.paymentIds instanceof Set))return deny('missing_ledger');
  if(ledger.orderIds.has(order.id))return deny('duplicate_order');
  const retail=units(order.price);
  if(retail===null||retail<=0n)return deny('price_undefined');
  if(payment?.origin!=='simulated_bank' || payment.status!=='settled'||payment.orderId!==order.id||
    payment.currency!==order.currency||!key(payment.id)||units(payment.amount)!==retail)return deny('payment_unverified');
  if(ledger.paymentIds.has(payment.id))return deny('duplicate_payment');
  if(!Array.isArray(policy.allowed)||!key(offer?.providerId)||!key(offer?.sku)||offer.variantId!==order.variantId||
    !policy.allowed.some(x=>x.providerId===offer.providerId&&x.sku===offer.sku&&x.variantId===order.variantId))return deny('sku_not_allowed');
  const age=now-Date.parse(offer.checkedAt);
  if(!Number.isFinite(age)||age<0||age>5*60_000||!Number.isSafeInteger(offer.stock)||offer.stock<1)return deny('stock_unverified');
  if(order.currency!==offer.currency||offer.currency!==policy.currency||ledger.currency!==offer.currency||
    ledger.providerId!==offer.providerId)return deny('currency_or_balance_unverified');
  const cost=units(offer.cost),balance=units(ledger.balance),spent=units(ledger.spentToday),
    maxPurchase=units(policy.maxPurchase),maxDay=units(policy.maxDay),minMargin=units(policy.minMargin);
  if([cost,balance,spent,maxPurchase,maxDay,minMargin].some(v=>v===null)||cost<=0n||maxPurchase<=0n||maxDay<=0n||minMargin<=0n)return deny('limits_missing');
  if(cost>maxPurchase||spent+cost>maxDay)return deny('spending_limit');
  if(balance<cost)return deny('insufficient_prepaid_balance');
  if(retail-cost<minMargin)return deny('insufficient_margin');
  return {mode:'simulation',eligible:true,reason:'eligible',externalOrders:0};
}
