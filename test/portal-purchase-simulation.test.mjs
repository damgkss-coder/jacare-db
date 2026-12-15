import test from 'node:test';
import assert from 'node:assert/strict';
import {simulatePortalPurchase} from '../src/portal-purchase-simulation.mjs';

const now=Date.now();
const fixture=()=>({
 order:{id:'demo-1',variantId:'demo-profile-30d',price:'10.00',currency:'USDT',quantity:1},
 payment:{id:'demo-verified-pay',origin:'simulated_bank',status:'settled',orderId:'demo-1',amount:'10',currency:'USDT'},
 offer:{providerId:'demo-source',sku:'demo-sku',variantId:'demo-profile-30d',cost:'7',currency:'USDT',stock:1,checkedAt:new Date(now-1000).toISOString()},
 policy:{simulationEnabled:true,allowed:[{providerId:'demo-source',sku:'demo-sku',variantId:'demo-profile-30d'}],maxPurchase:'7',maxDay:'12',minMargin:'3',currency:'USDT'},
 ledger:{providerId:'demo-source',currency:'USDT',balance:'10',spentToday:'5',orderIds:new Set(),paymentIds:new Set()}
});
test('piloto simulado aprueba dentro de los límites sin ejecutar nada',()=>{
 const input=fixture(),snapshot=structuredClone(input);
 assert.deepEqual(simulatePortalPurchase(input,now),{mode:'simulation',eligible:true,reason:'eligible',externalOrders:0});
 assert.deepEqual(input,snapshot);
});
test('el piloto bloquea precios ausentes, comprobantes no verificados y compras duplicadas',()=>{
 for(const [mutate,reason] of [
   [x=>x.policy.simulationEnabled=false,'disabled'],
   [x=>x.order.price=null,'price_undefined'],
   [x=>x.order.quantity=2,'invalid_order'],
   [x=>x.payment.origin='customer_screenshot','payment_unverified'],
   [x=>x.payment.amount='9.999999','payment_unverified'],
   [x=>x.payment.orderId='otro','payment_unverified'],
   [x=>x.ledger.orderIds.add(x.order.id),'duplicate_order'],
   [x=>x.ledger.paymentIds.add(x.payment.id),'duplicate_payment'],
   [x=>x.offer.sku='sku-diferente','sku_not_allowed'],
   [x=>x.offer.stock=null,'stock_unverified'],
   [x=>x.offer.checkedAt=new Date(now-301000).toISOString(),'stock_unverified'],
   [x=>x.ledger.providerId='otro','currency_or_balance_unverified'],
   [x=>x.ledger.balance='6.99','insufficient_prepaid_balance'],
   [x=>x.ledger.spentToday='5.01','spending_limit'],
   [x=>x.policy.maxPurchase='6.99','spending_limit'],
   [x=>x.policy.minMargin='3.01','insufficient_margin'],
   [x=>x.policy.maxDay=undefined,'limits_missing']
 ]){
   const data=fixture();mutate(data);
   assert.deepEqual(simulatePortalPurchase(data,now),{mode:'simulation',eligible:false,reason,externalOrders:0});
 }
});
