import test from 'node:test';
import assert from 'node:assert/strict';
import { applyOperation, capital, units } from '../src/ledger.mjs';
const initial = () => ({ wallets: [
  {id:'bank',name:'Banca Móvil',currency:'BOB',balance:'80'},
  {id:'binance',name:'Binance',currency:'USDT',balance:'8.2'},
  {id:'tecno',name:'TecnoStream',currency:'CREDIT',providerId:'tecno',balance:'0',basisUSDT:'0'}
], providers:[{id:'gudfy',paymentMode:'directo_binance',walletId:'binance'}, {id:'tecno',paymentMode:'prepago',walletId:'tecno'}],operations:[] });
const meta = (id='one') => ({id,idempotencyKey:id,date:'2026-10-19T12:00:00.000Z'});
const sale = {type:'sale',providerId:'gudfy',destinationId:'bank',cost:'3',received:'65',rate:'13',product:'Netflix · perfil · 30 días',client:{name:'Cliente',phone:'+59170000000'}};
test('Venta directa: descuenta Binance, suma Bs y calcula ganancia en una operación',()=>{
  const original=initial(), result=applyOperation(original,sale,meta());
  assert.equal(result.state.wallets[1].balance,'5.200000');
  assert.equal(result.state.wallets[0].balance,'145.000000');
  assert.equal(result.operation.profitUSDT,'2.000000');
  assert.equal(original.wallets[1].balance,'8.2');
});
test('Reintento de venta idempotente y clave reutilizada rechazada',()=>{
  const first=applyOperation(initial(),sale,meta());
  assert.equal(applyOperation(first.state,sale,meta()).duplicate,true);
  assert.throws(()=>applyOperation(first.state,{...sale,cost:'4'},meta()),/otra operación/);
  assert.equal(first.state.operations.length,1);
});
test('Recarga preserva capital; venta consume costo promedio de créditos',()=>{
  let state=initial(); const before=capital(state,'13');
  state=applyOperation(state,{type:'transfer',sourceId:'binance',destinationId:'tecno',sent:'4',received:'10',rate:'13'},meta('recarga')).state;
  assert.equal(capital(state,'13').totalUSDT,before.totalUSDT);
  assert.equal(state.wallets[2].basisUSDT,'4.000000');
  const result=applyOperation(state,{...sale,providerId:'tecno',cost:'3'},meta('venta'));
  assert.equal(result.operation.costUSDT,'1.200000');
  assert.equal(result.operation.profitUSDT,'3.800000');
  assert.equal(result.state.wallets[2].balance,'7.000000');
  assert.equal(result.state.wallets[1].balance,'4.200000');
});
test('Fondos insuficientes no producen escrituras parciales',()=>{
  const state=initial(), saved=JSON.stringify(state);
  assert.throws(()=>applyOperation(state,{...sale,cost:'9'},meta()),/insuficiente/);
  assert.equal(JSON.stringify(state),saved);
});
test('Cobro y costo en misma billetera y comisión una sola vez',()=>{
  const r=applyOperation(initial(),{...sale,destinationId:'binance',received:'5',fee:'0.2'},meta());
  assert.equal(r.state.wallets[1].balance,'10.000000');
  assert.equal(r.operation.profitUSDT,'1.800000');
});
test('Aporte de créditos requiere valoración explícita y no genera ganancia',()=>{
  const command={type:'deposit',walletId:'tecno',amount:'4.13',rate:'13',note:'Saldo inicial'};
  assert.throws(()=>applyOperation(initial(),command,meta()));
  const r=applyOperation(initial(),{...command,basisUSDT:'3.8'},meta());
  assert.equal(r.operation.profitUSDT,'0.000000');
  assert.equal(capital(r.state,'13').retainedUSDT,'3.800000');
});
test('No mezcla créditos de proveedores ni admite importes negativos',()=>{
  const state=initial(); state.wallets[2].providerId='otro';
  assert.throws(()=>applyOperation(state,{...sale,providerId:'tecno'},meta()),/propia billetera/);
  for(const v of ['-1','NaN','Infinity','1e3','0.0000001']) assert.throws(()=>units(v));
});
test('Consumo final de créditos agota base de costo sin residuos',()=>{
  const state=initial();state.wallets[2].balance='3';state.wallets[2].basisUSDT='1';
  let next=state;
  for(let i=0;i<3;i++) next=applyOperation(next,{...sale,providerId:'tecno',cost:'1'},meta(String(i))).state;
  assert.equal(next.wallets[2].basisUSDT,'0.000000');
});
test('Anulación conserva el original y restaura saldos sin duplicarse',()=>{
  const before=initial(),first=applyOperation(before,sale,meta('sale'));
  const reversed=applyOperation(first.state,{type:'reversal',targetId:'sale',note:'Importe equivocado',rate:'15'},meta('reverse'));
  assert.equal(reversed.state.wallets[1].balance,'8.200000');
  assert.equal(reversed.state.wallets[0].balance,'80.000000');
  assert.equal(reversed.operation.profitUSDT,'-2.000000');
  assert.equal(reversed.operation.rate,'13.000000');
  assert.equal(reversed.state.operations.length,2);
  assert.throws(()=>applyOperation(reversed.state,{type:'reversal',targetId:'sale',note:'Otra vez',rate:'13'},meta('twice')),/ya fue anulado/);
});
test('Rechaza fechas imposibles y créditos sin costo',()=>{
  assert.throws(()=>applyOperation(initial(),{...sale,expiresAt:'2026-02-30'},meta()),/Vencimiento/);
  assert.throws(()=>applyOperation(initial(),{...sale,providerId:'tecno'},meta()),/insuficiente/);
});
