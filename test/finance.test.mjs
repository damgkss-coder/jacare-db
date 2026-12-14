import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore,Store} from '../src/store.mjs';
import {report} from '../src/analytics.mjs';
import {validateBackup} from '../src/validation.mjs';
import {PGlite} from '@electric-sql/pglite';
const sale={type:'sale',providerId:'gudfy',destinationId:'bank',cost:'7',received:'100',quantity:'1',costEvidence:'confirmed',costBOB:'84.35',rate:'13',product:'Servicio de prueba',client:{name:'Cliente de prueba',phone:''}};
const balance=(s,id)=>s.wallets.find(w=>w.id===id).balance;
const baseline=s=>s.operation({type:'finance_baseline',rate:'13'},'baseline');
const fund=(s,amount='20',walletId='binance',key='fund')=>s.operation({type:'deposit',walletId,amount,rate:'13',note:'Capital'},key);
async function result(s){const b=await s.backup();validateBackup(b);return {b,r:report(b.state,b.operations)};}
test('7 USDT / 84.35 BOB / venta 100: tasa 12.05, margen 15.65 y reparto exacto',async()=>{
 const s=new MemoryStore();await fund(s);await s.operation(sale,'sale');await s.operation(sale,'sale');
 const {b,r}=await result(s),o=b.operations.find(o=>o.type==='sale'),f=r.finance;
 assert.equal(o.effectiveRate,'12.050000');assert.equal(o.profitBOB,'15.650000');assert.equal(o.commercialCostBOB,'91.000000');assert.equal(o.marginPct,'15.650000');
 assert.equal(r.profitBOB,'15.650000');assert.equal(balance(b.state,'bank'),'100.000000');assert.equal(balance(b.state,'binance'),'13.000000');
 assert.equal(b.state.accounts[0].costBOB,'84.350000');
 assert.deepEqual([f.salaryBOB,f.expansionBOB,f.warrantyBOB,f.marketingBOB],['6.260000','4.700000','3.130000','1.560000']);assert.equal(f.businessBoxBOB,'93.740000');
});
test('Aproximado pendiente; venta anterior confirmada sí alimenta asesoría sin mover saldos',async()=>{
 const s=new MemoryStore();await baseline(s);await fund(s);await s.operation({...sale,costEvidence:'approximate'},'approx');
 await s.operation({...sale,historical:true,saleDate:'2026-01-01'},'history');
 const {r}=await result(s);assert.equal(r.finance.profitBOB,'31.300000');assert.equal(r.finance.pendingProfitBOB,'15.650000');assert.equal(r.finance.salaryAvailableBOB,'6.260000');
 await assert.rejects(s.operation({type:'salary',walletId:'bank',amount:'6.27',rate:'13'},'salary'),/supera/);
});
test('Cantidad multiplica precios una vez; el costo BOB se introduce como total',async()=>{
 const s=new MemoryStore();await fund(s);await s.operation({...sale,quantity:'2',costBOB:'168.70'},'qty');
 const {b,r}=await result(s),o=b.operations.at(-1);assert.equal(o.cost,'14.000000');assert.equal(o.received,'200.000000');assert.equal(o.profitBOB,'31.300000');assert.equal(r.finance.marginPct,15.65);
 await assert.rejects(s.operation({...sale,quantity:'1.5'},'invalid'),/Cantidad/);
 await assert.rejects(s.operation({...sale,cost:'1',costBOB:'0'},'invalid2'),/positivo/);
});
test('Pérdidas, retiro limitado, idempotencia y anulación ajustan reservas sin duplicar gastos',async()=>{
 const s=new MemoryStore();await baseline(s);await fund(s);await s.operation(sale,'sale');
 const cmd={type:'salary',walletId:'bank',amount:'6.26',rate:'13'};await s.operation(cmd,'salary');await s.operation(cmd,'salary');
 assert.equal(balance(await s.read(),'bank'),'93.740000');assert.equal((await result(s)).r.profitBOB,'15.650000');
 await assert.rejects(s.operation({...cmd,amount:'0.01'},'over'),/supera/);
 await s.operation({...sale,cost:'1',costBOB:'13',received:'1'},'loss');const {r,b}=await result(s);assert.equal(r.finance.salaryAvailableBOB,'0.000000');assert.equal(r.finance.salaryOverdrawnBOB,'4.800000');
 const first=b.operations.find(o=>o.idempotencyKey==='sale');await fund(s,'10','bank','bank-topup');await s.operation({type:'reversal',targetId:first.id,note:'Corrección',rate:'13'},'undo');
 const end=await result(s);assert.equal(end.r.finance.allocationBaseBOB,'0.000000');
});
test('Préstamo 7 USDT, venta, recompra a 13 y devolución: no conserva una ganancia ficticia',async()=>{
 const s=new MemoryStore();await s.operation({type:'loan_receive',walletId:'binance',amount:'7',lender:'Prestamista',rate:'13'},'loan');
 const loan=(await s.read()).loans[0];assert.equal(loan.outstanding,'7.000000');assert.equal((await result(s)).r.profitBOB,'0.000000');
 await s.operation({...sale,loanId:loan.id,costEvidence:'approximate'},'sale');assert.equal((await result(s)).r.finance.allocationBaseBOB,'0.000000');
 await assert.rejects(s.operation({...sale,cost:'0.1',loanId:loan.id},'overloan'),/principal/);
 await s.operation({type:'transfer',sourceId:'bank',destinationId:'binance',sent:'91',received:'7',rate:'13'},'buyback');
 const repay={type:'loan_repay',loanId:loan.id,walletId:'binance',amount:'7',repaymentBOB:'91',rate:'13'};
 await s.operation(repay,'repay');await s.operation(repay,'repay');const {b,r}=await result(s);
 assert.equal(b.state.loans[0].outstanding,'0.000000');assert.equal(balance(b.state,'bank'),'9.000000');assert.equal(balance(b.state,'binance'),'0.000000');
 assert.equal(r.profitBOB,'9.000000');assert.equal(r.finance.profitBOB,'9.000000');assert.equal(r.finance.salaryBOB,'3.600000');
 await assert.rejects(s.operation(repay,'extra'),/supera/);
});
test('Préstamo ya incluido no duplica efectivo; pagos parciales y moneda correcta',async()=>{
 const s=new MemoryStore();await fund(s,'7');await s.operation({type:'loan_receive',walletId:'binance',amount:'7',lender:'A',rate:'13',alreadyIncluded:true},'loan');
 const loan=(await s.read()).loans[0];assert.equal(balance(await s.read(),'binance'),'7.000000');
 await assert.rejects(s.operation({type:'loan_repay',loanId:loan.id,walletId:'bank',amount:'1',rate:'13'},'wrong'),/importe real pagado/);
 await s.operation({type:'loan_repay',loanId:loan.id,walletId:'binance',amount:'2',repaymentBOB:'24',rate:'13'},'part');
 assert.equal((await s.read()).loans[0].outstanding,'5.000000');
 const {b}=await result(s);b.state.loans[0].outstanding='4.000000';assert.throws(()=>validateBackup(b),/historial/);
});
test('Conversión real 84.35 Bs → 7 USDT no crea ganancia contra tasa comercial 13',async()=>{
 const s=new MemoryStore();await fund(s,'200','bank');await s.operation({type:'transfer',sourceId:'bank',destinationId:'binance',sent:'84.35',received:'7',rate:'13'},'convert');
 const {b,r}=await result(s),o=b.operations.at(-1);assert.equal(o.transferRate,'12.050000');assert.equal(o.profitUSDT,'0.000000');assert.equal(r.profitBOB,'0.000000');
 await s.operation(sale,'sale');assert.equal((await result(s)).r.profitBOB,'15.650000');assert.equal(balance(await s.read(),'bank'),'215.650000');
});
test('Venta BOB exige costo consistente; hora imposible/futura no guarda nada',async()=>{
 const s=new MemoryStore();
 await assert.rejects(s.operation({...sale,historical:true,saleDate:'2026-01-01',costCurrency:'BOB',cost:'84',costBOB:'84.35'},'mismatch'),/coincidir/);
 await fund(s);
 for(const paymentAt of ['2026-02-30T12:00-04:00','2999-01-01T12:00-04:00','2026-01-01T12:00Z'])await assert.rejects(s.operation({...sale,paymentAt},paymentAt),/inválida/);
 await s.operation({...sale,paymentAt:'2026-01-01T12:00-04:00'},'time');assert.equal((await s.read()).operations.at(-1).paymentAt,'2026-01-01T12:00-04:00');
});
test('PostgreSQL persiste préstamo, cierre, ajuste y sueldo; rollback conserva deuda y dinero',async()=>{
 const db=new PGlite();await db.waitReady;const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const s=new Store({query,connect:async()=>({query,release(){}})});
 try{await s.init();await baseline(s);await s.operation({type:'loan_receive',walletId:'binance',amount:'7',lender:'A',rate:'13'},'loan');const l=(await s.read()).loans[0];
 await s.operation({...sale,loanId:l.id},'sale');const before=await s.backup();
 await assert.rejects(s.operation({type:'loan_repay',walletId:'binance',loanId:l.id,amount:'7',repaymentBOB:'91',rate:'13'},'no-money'),/insuficiente/);assert.deepEqual(await s.backup().then(b=>b.state),before.state);
 await s.operation({type:'transfer',sourceId:'bank',destinationId:'binance',sent:'84.35',received:'7',rate:'13'},'recharge');
 await s.operation({type:'loan_repay',walletId:'binance',loanId:l.id,amount:'7',repaymentBOB:'84.35',rate:'13'},'repay');
 await s.operation({type:'salary',walletId:'bank',amount:'6.26',rate:'13'},'salary');
 const {r,b}=await result(s);assert.equal(r.finance.salaryAvailableBOB,'0.000000');assert.equal(r.profitBOB,'15.650000');assert.equal(balance(b.state,'bank'),'9.390000');
 await s.init();assert.equal((await s.read()).loans[0].outstanding,'0.000000');
 }finally{await db.close();}
});

test('Devolver capital no usado antes de una venta no altera el costo de reponer lo financiado',async()=>{
 const s=new MemoryStore();await s.operation({type:'loan_receive',walletId:'binance',amount:'7',lender:'A',rate:'13'},'loan');const l=(await s.read()).loans[0];
 await s.operation({type:'loan_repay',loanId:l.id,walletId:'binance',amount:'2',repaymentBOB:'20',rate:'13'},'unused');
 await s.operation({...sale,cost:'5',costBOB:'60',loanId:l.id},'sale');
 await s.operation({type:'transfer',sourceId:'bank',destinationId:'binance',sent:'65',received:'5',rate:'13'},'replace');
 await s.operation({type:'loan_repay',loanId:l.id,walletId:'binance',amount:'5',repaymentBOB:'65',rate:'13'},'close');
 const {r,b}=await result(s);assert.equal(r.finance.profitBOB,'35.000000');assert.equal(b.state.loans[0].repaidUsedBOB,'65.000000');
});

test('Editar credenciales de una cuenta conserva el costo BOB explícito de la venta',async()=>{
 const {saveAccount}=await import('../src/accounts.mjs');
 const s=new MemoryStore();await fund(s);await s.operation(sale,'sale');
 const state=await s.read(),a=state.accounts[0];
 saveAccount(state,{...a,clientName:a.client.name,phone:'',username:'demo@example.test',password:'solo-prueba'},'clave-de-prueba-de-mas-de-32-caracteres');
 assert.equal(state.accounts[0].costBOB,'84.350000');assert.equal(state.accounts[0].rate,'13.000000');
});

test('Venta anterior sin precio permanece fuera de resultados y se completa sin mover saldos',async()=>{
 const db=new PGlite();await db.waitReady;const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const s=new Store({query,connect:async()=>({query,release(){}})});
 try{
  await s.init();await fund(s);
  const wallets=(await s.read()).wallets,command={...sale,historical:true,saleDate:'2026-10-19',received:'',destinationId:undefined};
  await assert.rejects(s.operation({...command,historical:false,destinationId:'bank'},'missing-current'),/Monto inválido/);
  await assert.rejects(s.operation({...command,received:'0',destinationId:'bank'},'zero'),/positivo/);
  const {id}=await s.operation(command,'past-pending');
  assert.equal((await s.operation(command,'past-pending')).duplicate,true);
  let {b,r}=await result(s);
  let saved=b.operations.find(o=>o.id===id);
  assert.equal(saved.received,null);assert.equal(saved.pricePending,true);assert.equal(saved.profitBOB,null);
  assert.equal(saved.costBOB,'84.350000');assert.equal(saved.saleDate,'2026-10-19');
  assert.equal(b.state.accounts.find(a=>a.saleId===id).costBOB,'84.350000');
  assert.equal(r.saleCount,0);assert.equal(r.finance.costBOB,'0.000000');assert.equal(r.profitBOB,'0.000000');
  assert.deepEqual(b.state.wallets,wallets);
  await assert.rejects(s.completeSalePrice(id,{unitPrice:'0',currency:'BOB'}),/positivo/);
  await assert.rejects(s.completeSalePrice(id,{unitPrice:'100',currency:'CREDIT'}),/Moneda/);
  await s.completeSalePrice(id,{unitPrice:'100',currency:'BOB'});
  assert.equal((await s.completeSalePrice(id,{unitPrice:'100',currency:'BOB'})).duplicate,true);
  await assert.rejects(s.completeSalePrice(id,{unitPrice:'99',currency:'BOB'}),/ya tiene/);
  ({b,r}=await result(s));saved=b.operations.find(o=>o.id===id);
  assert.equal(saved.received,'100.000000');assert.equal(saved.pricePending,false);assert.equal(saved.saleDate,'2026-10-19');
  assert.equal(b.state.accounts.filter(a=>a.saleId===id).length,1);
  assert.deepEqual(b.state.wallets,wallets);assert.deepEqual(saved.entries,[]);
  assert.equal(r.saleCount,1);assert.equal(r.finance.historicalIncomeBOB,'100.000000');assert.equal(r.profitBOB,'15.650000');
  const cancel=await s.operation(command,'old-to-cancel');
  await s.operation({type:'reversal',targetId:cancel.id,note:'Registro de prueba anulado',rate:'13'},'cancel-old');
  await assert.rejects(s.completeSalePrice(cancel.id,{unitPrice:'100',currency:'BOB'}),/anulada/);
  ({b,r}=await result(s));assert.equal(r.saleCount,1);assert.deepEqual(b.state.wallets,wallets);
 }finally{await db.close();}
});
