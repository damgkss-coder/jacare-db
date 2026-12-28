import test from 'node:test';
import assert from 'node:assert/strict';
import {applyOperation,capital} from '../src/ledger.mjs';
import {providerChargePolicies} from '../src/provider-charge-policy.mjs';
import {validateBackup} from '../src/validation.mjs';
import {configure} from '../src/config.mjs';
import {readFileSync} from 'node:fs';
const seed=JSON.parse(readFileSync(new URL('../src/seed.json',import.meta.url)));
const meta=(id)=>({id,idempotencyKey:id,date:'2026-12-28T00:00:00Z',businessDate:'2026-12-27'});
const run=(s,cmd,id)=>applyOperation(s,{rate:'13',...cmd},meta(id));
const wallet=(s,id)=>s.wallets.find(w=>w.id===id);
function fixture(){
 let s={...structuredClone(seed),operations:[]};
 configure(s,'provider',{name:'Cygnus Streaming',paymentMode:'prepago',url:'https://www.cygnusstream.com/',currency:'USDT'});
 const p=s.providers.find(p=>p.name==='Cygnus Streaming');
 // Simulate a pre-update USDT wallet; all original movements retain their currency.
 const w=wallet(s,p.walletId);w.currency='USDT';delete w.basisUSDT;
 s=run(s,{type:'deposit',walletId:'binance',amount:'20',note:'Prueba'},'initial').state;
 return {s,p,oldId:w.id};
}
test('Cygnus: migración explícita, recarga 10 USDT por 34 PEN y venta 16 PEN sin cobrar otra vez Binance',()=>{
 let {s,p,oldId}=fixture();
 assert.equal(providerChargePolicies(s.providers).get(p.id).currency,'PEN');
 assert.throws(()=>run(s,{type:'sale',providerId:p.id,destinationId:'bank',cost:'4.71',received:'80',product:'Cuenta',client:{name:'Demo'}},'blocked'),/soles/);
 const mig=run(s,{type:'set_balance',walletId:oldId,expectedBalance:'0',amount:'0',currency:'PEN',basisUSDT:'0'},'migration');
 s=mig.state;const id=s.providers.find(x=>x.id===p.id).walletId;
 assert.equal(wallet(s,oldId).archived,true);
 assert.equal(wallet(s,id).currency,'PEN');
 assert.equal(wallet(s,id).balance,'0.000000');
 const initialCapital=capital(s,'13').totalUSDT;
 const transfer={type:'transfer',intent:'provider_recharge',sourceId:'binance',destinationId:id,sent:'10',received:'34'};
 const recharge=run(s,transfer,'recarga');s=recharge.state;
 assert.equal(recharge.operation.penPerUSDT,'3.400000');
 assert.equal(recharge.operation.profitUSDT,'0.000000');
 assert.equal(wallet(s,'binance').balance,'10.000000');
 assert.equal(wallet(s,id).basisUSDT,'10.000000');
 assert.equal(capital(s,'13').totalUSDT,initialCapital);
 assert.equal(run(s,transfer,'recarga').duplicate,true);
 const sale=run(s,{type:'sale',providerId:p.id,destinationId:'bank',cost:'16',costCurrency:'PEN',received:'80',product:'Cuenta',client:{name:'Demo'}},'sale');
 s=sale.state;assert.equal(sale.operation.costUSDT,'4.705882');assert.equal(sale.operation.costBOB,'61.176466');
 assert.equal(wallet(s,id).balance,'18.000000');assert.equal(wallet(s,id).basisUSDT,'5.294118');
 assert.equal(wallet(s,'binance').balance,'10.000000');assert.equal(sale.operation.costCurrency,'PEN');
 assert.equal(s.accounts.find(a=>a.saleId==='sale').currency,'PEN');
 assert.doesNotThrow(()=>validateBackup({format:'jacare-v4',state:s,operations:s.operations}));
 const back=run(s,{type:'reversal',targetId:'sale',note:'Prueba'},'reversal');
 assert.equal(wallet(back.state,id).balance,'34.000000');assert.equal(wallet(back.state,id).basisUSDT,'10.000000');
 assert.equal(wallet(back.state,'binance').balance,'10.000000');
 assert.doesNotThrow(()=>validateBackup({format:'jacare-v4',state:back.state,operations:back.state.operations}));
});
test('Cygnus: ajustes requieren base y recargas posteriores conservan el costo promedio',()=>{
 let {s,p,oldId}=fixture();
 assert.throws(()=>run(s,{type:'set_balance',walletId:oldId,expectedBalance:'0',amount:'18',currency:'PEN',basisUSDT:'0'},'bad'),/valor/);
 s=run(s,{type:'set_balance',walletId:oldId,expectedBalance:'0',amount:'18',currency:'PEN',basisUSDT:'5.294118'},'adjust').state;
 const id=s.providers.find(x=>x.id===p.id).walletId;
 const r=run(s,{type:'transfer',intent:'provider_recharge',sourceId:'binance',destinationId:id,sent:'10',received:'35'},'next');
 assert.equal(wallet(r.state,id).balance,'53.000000');assert.equal(wallet(r.state,id).basisUSDT,'15.294118');
 assert.throws(()=>run(r.state,{type:'sale',providerId:p.id,destinationId:'bank',cost:'4.71',costCurrency:'USDT',received:'80',product:'Cuenta',client:{name:'Demo'}},'wrong'),/soles/);
});
