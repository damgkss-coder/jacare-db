import test from 'node:test';import assert from 'node:assert/strict';
import {MemoryStore,Store} from '../src/store.mjs';import {report} from '../src/analytics.mjs';import {validateBackup} from '../src/validation.mjs';import {PGlite} from '@electric-sql/pglite';
const buy={type:'inventory_purchase',providerId:'gudfy',product:'Gemini Pro 18 meses',walletId:'bank',currency:'BOB',cost:'52',rate:'13',totalSlots:6,reservedSlots:1,purchasedAt:'2026-10-24',expiresAt:'2028-04-24',alreadyIncluded:true};
const sale={type:'sale',destinationId:'bank',received:'35',rate:'13',client:{name:'Cliente prueba',phone:''},quantity:1};
const bal=(s,id)=>s.wallets.find(w=>w.id===id).balance;
const deposit=(s,id,amount,key=id)=>s.operation({type:'deposit',walletId:id,amount,rate:'13',note:'Capital'},key);
async function snapshot(s){const b=await s.backup();validateBackup(b);return {...b,report:report(b.state,b.operations)};}
test('52 Bs, seis espacios y uno personal: cinco costos 10.40; dos ventas anteriores sin tocar saldos',async()=>{
 const s=new MemoryStore();await deposit(s,'bank','70');const before=await s.read();await s.operation(buy,'buy');const batch=(await s.read()).inventory[0];
 assert.equal(batch.slots.length,5);assert.ok(batch.slots.every(s=>s.costBOB==='10.400000'));
 for(let i=0;i<2;i++)await s.operation({...sale,inventoryId:batch.id,historical:true,saleDate:'2026-10-25',client:{name:'Cliente '+i,phone:''}},'sale'+i);
 const b=await snapshot(s);assert.deepEqual(b.state.wallets,before.wallets);assert.equal(b.report.profitBOB,'49.200000');assert.equal(b.report.finance.profitBOB,'49.200000');assert.equal(b.report.finance.inventoryBOB,'31.200000');assert.equal(b.state.inventory[0].slots.filter(s=>!s.saleId).length,3);assert.equal(b.state.accounts.length,2);assert.equal(b.state.accounts[0].inventoryId,batch.id);
});
test('Compra nueva descuenta 52 una vez; ventas solo ingresan 35; asignación ignora costo manipulado',async()=>{
 const s=new MemoryStore();await deposit(s,'bank','52');await s.operation({...buy,alreadyIncluded:false},'buy');const batch=(await s.read()).inventory[0];assert.equal(bal(await s.read(),'bank'),'0.000000');
 const cmd={...sale,inventoryId:batch.id,cost:'0.1',costBOB:'0.1'};await s.operation(cmd,'sell');await s.operation(cmd,'sell');
 const b=await snapshot(s);assert.equal(bal(b.state,'bank'),'35.000000');assert.equal(b.operations.at(-1).costBOB,'10.400000');assert.equal(b.report.finance.profitBOB,'24.600000');
});
test('Cada perfil solo se asigna una vez; sexta venta rechazada; anular libera exactamente su costo',async()=>{
 const s=new MemoryStore();await s.operation(buy,'buy');const batch=(await s.read()).inventory[0];
 for(let i=1;i<=5;i++)await s.operation({...sale,inventoryId:batch.id,slotNumber:i},'s'+i);
 const full=await snapshot(s);assert.equal(full.report.finance.inventoryBOB,'0.000000');assert.equal(full.report.profitBOB,'123.000000');
 await assert.rejects(s.operation({...sale,inventoryId:batch.id},'over'),/espacios/);
 await assert.rejects(s.operation({type:'reversal',targetId:batch.id,note:'Prueba',rate:'13'},'undo-buy'),/Primero/);
 const sold=full.operations.find(o=>o.type==='sale');await s.operation({type:'reversal',targetId:sold.id,note:'Prueba',rate:'13'},'undo-sale');
 const undo=await snapshot(s);assert.equal(undo.report.finance.inventoryBOB,'10.400000');assert.equal(undo.report.profitBOB,'98.400000');
 await s.operation({...sale,inventoryId:batch.id,slotNumber:sold.slotNumber},'replace');await snapshot(s);
});
test('Compra: reparto conserva microdecimales, fechas y límites; backup detecta perfiles alterados',async()=>{
 const s=new MemoryStore();await s.operation({...buy,cost:'10',totalSlots:4,reservedSlots:1},'thirds');const b=await snapshot(s),slots=b.state.inventory[0].slots;
 assert.deepEqual(slots.map(s=>s.costBOB),['3.333334','3.333333','3.333333']);
 await assert.rejects(s.operation({...buy,reservedSlots:6},'bad'),/espacios/);
 await assert.rejects(s.operation({...sale,inventoryId:b.state.inventory[0].id,expiresAt:'2030-01-01'},'late'),/vencer/);
 b.state.inventory[0].slots[0].costBOB='10';assert.throws(()=>validateBackup(b),/costo/);
});
test('Venta antigua independiente con Binance en cero ignora fondos y suma resultados',async()=>{
 const s=new MemoryStore(),before=await s.read();await s.operation({...sale,providerId:'gudfy',product:'Disney perfil',cost:'1',costCurrency:'USDT',historical:true,saleDate:'2026-10-24'},'old');const b=await snapshot(s);
 assert.deepEqual(b.state.wallets,before.wallets);assert.equal(b.report.profitBOB,'22.000000');assert.equal(b.report.finance.totalSales,1);
});
test('Devolver 7 USDT desde banco descuenta 91 Bs, con idempotencia y sin exigir saldo Binance',async()=>{
 const s=new MemoryStore();await deposit(s,'bank','100');await s.operation({type:'loan_receive',walletId:'binance',amount:'7',lender:'Anterior',rate:'13',alreadyIncluded:true},'loan');const loan=(await s.read()).loans[0];
 const cmd={type:'loan_repay',loanId:loan.id,walletId:'bank',amount:'7',repaymentBOB:'91',rate:'13'};await s.operation(cmd,'return');await s.operation(cmd,'return');const b=await snapshot(s);
 assert.equal(bal(b.state,'bank'),'9.000000');assert.equal(bal(b.state,'binance'),'0');assert.equal(b.state.loans[0].outstanding,'0.000000');assert.equal(b.report.profitBOB,'0.000000');
});
test('Caja chica: 3 propios + 4 prestados; compra 7, venta, reposición y devolución al prestamista',async()=>{
 const s=new MemoryStore();await deposit(s,'binance','3');await s.operation({type:'loan_receive',toPetty:true,amount:'4',lender:'Prestamista',rate:'13'},'loan');const loan=(await s.read()).loans[0];
 await s.operation({type:'loan_draw',loanId:loan.id,walletId:'binance',amount:'4',rate:'13'},'draw');assert.equal(bal(await s.read(),'binance'),'7.000000');
 await s.operation({...sale,providerId:'gudfy',product:'Servicio',cost:'7',costBOB:'84',costEvidence:'confirmed',received:'100'},'sale');
 await s.operation({type:'loan_refill',loanId:loan.id,walletId:'bank',amount:'4',repaymentBOB:'48',rate:'13'},'refill');let b=await snapshot(s);assert.equal(bal(b.state,'bank'),'52.000000');assert.equal(bal(b.state,'loan-petty'),'4.000000');assert.equal(b.state.loans[0].outstanding,'4.000000');
 await s.operation({type:'loan_repay',loanId:loan.id,walletId:'loan-petty',amount:'4',repaymentBOB:'48',rate:'13'},'pay');b=await snapshot(s);assert.equal(b.state.loans[0].outstanding,'0.000000');assert.equal(bal(b.state,'loan-petty'),'0.000000');assert.equal(b.report.profitBOB,'16.000000');
});
test('Caja chica: pago directo desde banco, fondos insuficientes y límites no dejan escrituras parciales',async()=>{
 const s=new MemoryStore();await s.operation({type:'loan_receive',toPetty:true,amount:'10',lender:'P',rate:'13'},'loan');const l=(await s.read()).loans[0];
 await s.operation({type:'loan_draw',loanId:l.id,walletId:'binance',amount:'4',rate:'13'},'draw');const before=await s.backup();
 await assert.rejects(s.operation({type:'loan_repay',loanId:l.id,walletId:'bank',amount:'4',repaymentBOB:'48',rate:'13'},'bad'),/insuficiente/);assert.deepEqual((await s.backup()).state,before.state);
 await assert.rejects(s.operation({type:'loan_draw',loanId:l.id,walletId:'binance',amount:'7',rate:'13'},'over'),/queda/);
 await deposit(s,'bank','48');await s.operation({type:'loan_repay',loanId:l.id,walletId:'bank',amount:'4',repaymentBOB:'48',rate:'13'},'pay');const b=await snapshot(s);assert.equal(b.state.loans[0].outstanding,'6.000000');assert.equal(bal(b.state,'bank'),'0.000000');assert.equal(bal(b.state,'loan-petty'),'6.000000');
});
test('Devolución ya ajustada manualmente actualiza solo la deuda del préstamo anterior',async()=>{
 const s=new MemoryStore();await s.operation({type:'loan_receive',walletId:'binance',amount:'7',lender:'P',alreadyIncluded:true,rate:'13'},'loan');const l=(await s.read()).loans[0],before=(await s.read()).wallets;
 await s.operation({type:'loan_repay',loanId:l.id,walletId:'bank',amount:'7',repaymentBOB:'91',alreadyIncluded:true,rate:'13'},'pay');const b=await snapshot(s);assert.deepEqual(b.state.wallets,before);assert.equal(b.state.loans[0].outstanding,'0.000000');
});
test('PostgreSQL: compra y perfil persisten; bloqueo impide asignar dos veces; reembolso mantiene respaldo',async()=>{
 const db=new PGlite();await db.waitReady;const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);const s=new Store({query,connect:async()=>({query,release(){}})});
 try{await s.init();await s.operation(buy,'buy');const batch=(await s.read()).inventory[0];await s.operation({...sale,inventoryId:batch.id,slotNumber:1,historical:true,saleDate:'2026-10-25'},'sale');await s.init();assert.equal((await s.read()).inventory[0].slots[0].saleId,(await s.read()).accounts[0].saleId);
 await assert.rejects(s.operation({...sale,inventoryId:batch.id,slotNumber:1},'duplicate-slot'),/vendido/);await snapshot(s);
 await s.operation({type:'loan_receive',walletId:'binance',amount:'7',lender:'P',rate:'13',alreadyIncluded:true},'loan');const l=(await s.read()).loans[0];await deposit(s,'bank','100');await s.operation({type:'loan_repay',loanId:l.id,walletId:'bank',amount:'7',repaymentBOB:'91',rate:'13'},'return');assert.equal(bal((await snapshot(s)).state,'bank'),'9.000000');
 }finally{await db.close();}
});
test('Caja chica protegida: no acepta compras, cobros ni ajustes fuera de su circuito; devolución USDT sin conversión obligatoria',async()=>{
 const s=new MemoryStore();await s.operation({type:'loan_receive',toPetty:true,amount:'10',lender:'P',rate:'13'},'loan');const l=(await s.read()).loans[0];
 const before=(await s.backup()).state;
 for(const [i,cmd] of [
 {type:'deposit',walletId:'loan-petty',amount:'1',rate:'13',note:'No'},
 {...buy,alreadyIncluded:false,walletId:'loan-petty',currency:'USDT',cost:'1',costBOB:'13',costEvidence:'confirmed'},
 {...sale,providerId:'gudfy',product:'No',historical:true,saleDate:'2026-10-25',cost:'1',destinationId:'loan-petty'},
 {type:'loan_receive',walletId:'loan-petty',amount:'1',lender:'P',rate:'13',alreadyIncluded:true}
 ].entries())await assert.rejects(s.operation(cmd,'invalid'+i));
 assert.deepEqual((await s.backup()).state,before);
 await s.operation({type:'loan_repay',loanId:l.id,walletId:'loan-petty',amount:'10',rate:'13'},'pay');const b=await snapshot(s);assert.equal(b.state.loans[0].outstanding,'0.000000');assert.equal(bal(b.state,'loan-petty'),'0.000000');assert.equal(b.report.profitBOB,'0.000000');
});
test('Dos intentos simultáneos por el mismo perfil solo registran una venta',async()=>{
 const s=new MemoryStore();await s.operation(buy,'buy');const batch=(await s.read()).inventory[0];const cmd={...sale,inventoryId:batch.id,slotNumber:1};const results=await Promise.allSettled([s.operation(cmd,'one'),s.operation(cmd,'two')]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);const b=await snapshot(s);assert.equal(bal(b.state,'bank'),'35.000000');assert.equal(b.state.accounts.length,1);
});
