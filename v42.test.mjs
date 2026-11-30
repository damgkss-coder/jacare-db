import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore} from '../src/store.mjs';
import {report} from '../src/analytics.mjs';
import {validateBackup} from '../src/validation.mjs';
import {configure} from '../src/config.mjs';
import {createQuoteService,parseQuote} from '../src/binance.mjs';
const sale={type:'sale',providerId:'gudfy',destinationId:'bank',cost:'1',received:'20',fee:'0',rate:'13',product:'Netflix',client:{name:'Cliente ejemplo',phone:''}};
test('Compra 1 USDT, venta 20 Bs: ganancia exactamente 7 Bs',async()=>{
 const s=new MemoryStore();await s.operation({type:'set_balance',walletId:'binance',amount:'10',expectedBalance:'0',rate:'13'},'fund');
 await s.operation(sale,'sale');const b=await s.backup();
 assert.equal(b.operations[1].profitBOB,'7.000000');
 assert.equal(report(b.state,b.operations).profitBOB,'7.000000');
 assert.equal(b.state.wallets.find(w=>w.id==='bank').balance,'20.000000');
 assert.equal(b.state.wallets.find(w=>w.id==='binance').balance,'9.000000');validateBackup(b);
 await s.operation({type:'reversal',targetId:b.operations[1].id,note:'Corrección',rate:'15'},'undo');
 const reverted=await s.backup();assert.equal(report(reverted.state,reverted.operations).profitBOB,'0.000000');
});
test('Venta antigua sin fondos: conserva saldos, vencimiento pasado e historial incluido en resultados',async()=>{
 const s=new MemoryStore(),before=(await s.read()).wallets;
 const command={...sale,historical:true,saleDate:'2026-01-01',expiresAt:'2026-02-01',costCurrency:'USDT'};
 await s.operation(command,'historical');await s.operation(command,'historical');
 const b=await s.backup();assert.deepEqual(b.state.wallets,before);assert.equal(b.operations.length,1);
 assert.equal(b.operations[0].profitBOB,'7.000000');assert.equal(b.operations[0].entries.length,0);
 assert.equal(report(b.state,b.operations).saleCount,1);assert.equal(report(b.state,b.operations).profitBOB,'7.000000');validateBackup(b);
 await assert.rejects(s.operation({...command,saleDate:'2026-02-30'},'bad'),/Fecha/);
 await s.operation({type:'reversal',targetId:b.operations[0].id,note:'Anular histórico',rate:'13'},'reverse');
 const r=await s.backup();assert.deepEqual(r.state.wallets,before);validateBackup(r);assert.equal(report(r.state,r.operations).saleCount,0);
});
test('Monedas de compra histórica BOB y cobro USDT se convierten una sola vez',async()=>{
 const s=new MemoryStore();await s.operation({...sale,historical:true,saleDate:'2026-01-01',costCurrency:'BOB',cost:'13',destinationId:'binance',received:'2'},'history-bob');
 assert.equal((await s.backup()).operations[0].profitBOB,'13.000000');
});
test('Binance: origen validado, caché compartida, rechazo de respuesta equivocada',async()=>{
 const payload={success:true,data:{asset:'USDT',fiat:'BOB',price:11.86}};
 assert.equal(parseQuote(payload),'11.860000');assert.throws(()=>parseQuote({success:true,data:{...payload.data,fiat:'USD'}}));
 let calls=0;const q=createQuoteService(async url=>{calls++;assert.ok(url.startsWith('https://www.binance.com/'));assert.ok(url.includes('tradeType=BUY'));return {ok:true,json:async()=>payload};});
 const [a,b]=await Promise.all([q(),q()]);assert.equal(calls,1);assert.equal(a.rate,b.rate);assert.equal(a.stale,false);
 const failure=createQuoteService(async()=>{throw Error('blocked');});const unavailable=await failure();assert.equal(unavailable.rate,undefined);assert.equal(unavailable.stale,true);
});
test('Recuperar Tecno mantiene saldos, evita duplicados y modelo puede elegirse sin cambiar secretos',async()=>{
 const s=new MemoryStore(),data=s.state;data.providers.find(p=>p.id==='tecno').archived=true;
 configure(data,'restore-providers',{});configure(data,'restore-providers',{});
 assert.equal(data.providers.filter(p=>p.id==='tecno').length,1);assert.equal(data.providers.find(p=>p.id==='tecno').archived,false);
 configure(data,'ai-model',{model:'gemini-3.1-flash-lite'});assert.equal(data.settings.aiModel,'gemini-3.1-flash-lite');
 assert.throws(()=>configure(data,'ai-model',{model:'gemini-2.5-flash-image'}),/texto/);
});
