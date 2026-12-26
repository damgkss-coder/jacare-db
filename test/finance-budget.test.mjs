import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {makeServer} from '../src/server.mjs';
import {MemoryStore,Store,today} from '../src/store.mjs';
import {financeBudgetView} from '../src/finance-budget.mjs';
import {validateBackup} from '../src/validation.mjs';

const pass='administrador-ficticio-para-presupuesto',sellerPass='vendedor-ficticio-para-presupuesto';
const path='/api/finance-budget',op='/api/operation';
const actor={id:'admin',name:'Piero',role:'admin'};
async function boot(store){
  const reserve=http.createServer();
  await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
  const {port}=reserve.address(),origin='http://127.0.0.1:'+port;
  const app=makeServer(store,{origin,password:pass,secret:'presupuesto-ficticio-de-32-caracteres-o-mas',hqWorker:false});
  await new Promise(resolve=>reserve.close(resolve));
  await new Promise((resolve,reject)=>{app.once('error',reject);app.listen(port,'127.0.0.1',resolve);});
  return {
    async close(){await new Promise(resolve=>app.close(resolve));},
    async login(username,password){
      let cookie='';
      async function call(url,body,headers={}){
        const r=await fetch(origin+url,{method:body===undefined?'GET':'POST',headers:{Cookie:cookie,Origin:origin,
          'X-Jacare-Request':'1','Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
        return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')};
      }
      if(username){
        const r=await call('/api/login',{username,password});
        assert.equal(r.status,200);cookie=r.cookie.split(';')[0];
      }
      return call;
    },
  };
}
async function seedBusiness(store){
  await store.operation({type:'deposit',walletId:'bank',amount:'800',rate:'13',note:'Fondo ficticio'},'budget-test-opening',actor);
  await store.operation({type:'finance_baseline',rate:'13'},'budget-test-baseline',actor);
  await store.operation({type:'sale',providerId:'gudfy',destinationId:'bank',cost:'40.50',costCurrency:'BOB',received:'500',
    rate:'13',product:'Suscripción de prueba',client:{name:'Cliente ficticio',phone:''},historical:true,saleDate:today()},'budget-test-sale',actor);
}
const salary=(key,amount)=>({key,command:{type:'salary',walletId:'bank',amount,rate:'13',note:'Sueldo ficticio'}});
const manual=(category,amountBs,purpose='Retiro planificado de ejemplo')=>({id:randomUUID(),category,amountBs,purpose,date:today()});
// Una nota sin cuenta solo entra como fixture de una versión anterior.
function seedLegacy(store,{amountBs,...row}){
  return store.createBudgetWithdrawal({...row,amountCents:Math.round(Number(String(amountBs).replace(',','.'))*100)},actor);
}


test('Las notas antiguas se leen sin mover caja y no se pueden crear sin una cuenta',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    await seedBusiness(store);
    const admin=await app.login('admin',pass),anon=await app.login();
    const initial=(await admin(path)).data;
    assert.equal(initial.budget.salary.allocatedBs,183.8);
    assert.equal(initial.budget.guarantees.allocatedBs,91.9);
    assert.equal(initial.budget.marketing.allocatedBs,45.95);
    assert.equal(initial.salaryCashAvailableBs,183.8);
    assert.equal((await anon(path)).status,401);
    assert.equal((await admin('/api/users/save',{name:'Patrick',username:'patrick',password:sellerPass})).status,200);
    const seller=await app.login('patrick',sellerPass);
    const input=manual('salary','40,00','Sueldo anotado en el plan');
    assert.equal((await seller(path)).status,403);assert.equal((await seller(path,input)).status,403);
    assert.equal((await admin(path,input,{Origin:'https://otro.example'})).status,403);
    assert.equal((await admin(op,salary('cash-before-manual','30'))).status,200);
    const before=await store.read();
    for(const category of ['salary','expansion','guarantees','marketing']){
      const reply=await admin(path,manual(category,'10'));
      assert.equal(reply.status,400);
      assert.match(reply.data.error,/Selecciona una cuenta de salida/);
    }
    await seedLegacy(store,input);
    await seedLegacy(store,manual('guarantees',100,'Garantía de ejemplo'));
    await seedLegacy(store,manual('marketing','60.00','Anuncio de ejemplo'));
    for(const invalid of [
      {...manual('marketing',0),walletAmount:'1'},{...manual('marketing','12.345'),walletAmount:'12.345'},
      {...manual('marketing',5),date:'2026-02-30'},{...manual('marketing',5),date:'2099-12-31'},
      manual('marketing',5,'  '),{...manual('marketing',5),walletCurrency:'USDT'},
    ])assert.equal((await admin(path,{walletId:'bank',walletCurrency:'BOB',walletAmount:'5',...invalid})).status,400,JSON.stringify(invalid));
    assert.deepEqual(await store.read(),before,'el presupuesto no cambia operaciones, inventario ni saldos');

    const tracked=(await admin(path)).data;
    assert.deepEqual(tracked.budget.salary,{allocatedBs:183.8,withdrawnBs:70,availableBs:113.8,cashWithdrawnBs:30,manualWithdrawnBs:40});
    assert.equal(tracked.budget.guarantees.availableBs,-8.1);assert.equal(tracked.budget.marketing.availableBs,-14.05);
    assert.equal(tracked.withdrawals.length,4);
    assert.equal(tracked.withdrawals.filter(o=>o.source==='cash').length,1);
    assert.equal(tracked.salaryCashAvailableBs,113.8);
    const finance=(await admin('/api/report')).data.finance;
    assert.equal(finance.salaryAvailableBOB,'113.800000');
    assert.equal(finance.salaryWithdrawnBOB,'30.000000');
    assert.equal(finance.manualSalaryWithdrawnBOB,'40.000000');
    assert.equal(finance.projectedExpansionBOB,'137.850000');
    assert.equal(finance.projectedSalaryBOB,'183.800000');
    // Un registro presupuestario no reduce el beneficio real otra vez.
    assert.equal(finance.profitBOB,'459.500000');
    const tooMuch=await admin(op,salary('cash-would-overspend','120'));
    assert.equal(tooMuch.status,400);
    assert.deepEqual(await store.read(),before);
    assert.equal((await admin(op,salary('cash-exact-remaining','113.80'))).status,200);
    assert.equal((await admin(path)).data.salaryCashAvailableBs,0);
  }finally{await app.close();}
});

test('PostgreSQL conserva el registro, no duplica sueldo previamente pagado y protege el retiro real',async()=>{
  const db=new PGlite();await db.waitReady;
  const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
  const pool={query,connect:async()=>({query,release(){}})};
  const store=new Store(pool);await store.init();await seedBusiness(store);
  let app=await boot(store);
  try{
    const admin=await app.login('admin',pass);
    assert.equal((await admin(op,salary('cash-postgres-before-manual','20'))).status,200);
    const withdrawal=manual('salary','150.50','Sueldo de ejemplo');
    const row=await seedLegacy(store,withdrawal);
    assert.deepEqual(await seedLegacy(store,withdrawal),row);
    assert.equal((await query('SELECT count(*)::int AS n FROM finance_budget_withdrawals')).rows[0].n,1);
    assert.equal((await query("SELECT count(*)::int AS n FROM audit WHERE action='finance-budget:withdrawal'")).rows[0].n,1);
    assert.equal((await query("SELECT count(*)::int AS n FROM operations WHERE data->>'type'='salary'")).rows[0].n,1);
    await app.close();app=await boot(new Store(pool));
    const reopened=await app.login('admin',pass);
    const read=await reopened(path);
    assert.equal(read.status,200);
    assert.deepEqual(read.data.budget.salary,{allocatedBs:183.8,withdrawnBs:170.5,availableBs:13.3,cashWithdrawnBs:20,manualWithdrawnBs:150.5});
    const old=await reopened(op,salary('cash-postgres-before-manual','20'));
    assert.equal(old.status,200);assert.equal(old.data.duplicate,true,'un reintento de un retiro real válido no se vuelve a debitar');
    assert.equal((await reopened(op,salary('cash-postgres-rejected','15'))).status,400);
    assert.equal((await query("SELECT count(*)::int AS n FROM operations WHERE data->>'type'='salary'")).rows[0].n,1);
  }finally{await app.close();await db.close();}
});

test('Los retiros previos al punto de partida siguen en el historial, fuera del saldo del período',async()=>{
  const store=new MemoryStore(),app=await boot(store);
  try{
    const admin=await app.login('admin',pass);
    const previous=manual('salary',75,'Retiro de un período anterior');
    await seedLegacy(store,previous);
    await new Promise(resolve=>setTimeout(resolve,5));
    await seedBusiness(store);
    const current=manual('salary',15,'Retiro del período actual');
    await seedLegacy(store,current);
    const view=(await admin(path)).data;
    assert.equal(view.withdrawals.find(x=>x.id===previous.id).countsTowardBudget,false);
    assert.equal(view.withdrawals.find(x=>x.id===current.id).countsTowardBudget,true);
    assert.equal(view.budget.salary.withdrawnBs,15);
    assert.equal(view.budget.salary.availableBs,168.8);
    assert.equal(view.salaryCashAvailableBs,168.8);
    assert.equal((await admin('/api/report')).data.finance.salaryAvailableBOB,'168.800000');
    assert.equal((await admin(op,salary('cash-allowed-current-window',160))).status,200);
  }finally{await app.close();}
});

for(const storage of ['Memoria','PostgreSQL'])test(storage+': gasto de reinversión desde Binance, sobre y Capital sin dobles débitos',async()=>{
  const db=storage==='PostgreSQL'?new PGlite():null;let store=new MemoryStore();
  if(db){
    await db.waitReady;
    const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
    store=new Store({query,connect:async()=>({query,release(){}})});await store.init();
  }
  const app=await boot(store);
  try{
    await seedBusiness(store);
    await store.operation({type:'deposit',walletId:'binance',amount:'50',rate:'13',note:'Fondo ficticio'},'budget-binance-opening',actor);
    const admin=await app.login('admin',pass),before=await store.read();
    const initial=(await admin(path)).data;
    const request={...manual('expansion','187.68','Acceso al panel ficticio'),walletId:'binance',walletCurrency:'USDT',walletAmount:'16'};
    const accepted=await admin(path,request);
    assert.equal(accepted.status,200,JSON.stringify(accepted.data));
    assert.deepEqual((await admin(path,{...request,amountBs:'187,68',walletAmount:'16.000000'})).data,accepted.data);
    assert.equal((await admin(path,{...request,amountBs:'170'})).status,409);
    assert.equal((await admin(op,{key:'try-direct-budget',command:{type:'budget_expense'}})).status,400);
    assert.equal((await admin(path,{...request,id:randomUUID(),walletCurrency:'BOB',walletAmount:'187.68'})).status,400);
    assert.equal((await admin(path,{...request,id:randomUUID(),walletAmount:'999'})).status,400);
    const after=(await admin('/api/state')).data;
    assert.equal(after.wallets.find(w=>w.id==='binance').balance,'34.000000');
    assert.equal(after.wallets.find(w=>w.id==='bank').balance,before.wallets.find(w=>w.id==='bank').balance);
    assert.equal(after.operations.length,before.operations.length+1);
    const view=(await admin(path)).data;
    assert.equal(view.budget.expansion.allocatedBs,initial.budget.expansion.allocatedBs);
    assert.equal(view.budget.expansion.withdrawnBs,187.68);
    assert.equal(view.budget.expansion.availableBs,-49.83);
    assert.equal(view.withdrawals.find(o=>o.id===accepted.data.operationId).walletAmount,'16.000000');
    assert.equal((await admin('/api/report')).data.finance.profitBOB,'459.500000');
    const revoke={key:'reverse-fictitious-budget-expense',command:{type:'reversal',targetId:accepted.data.operationId,rate:'13',note:'Corregir el registro ficticio'}};
    assert.equal((await admin(op,revoke)).status,200);
    assert.equal((await store.read()).wallets.find(w=>w.id==='binance').balance,'50.000000');
    const reversed=(await admin(path)).data;
    assert.equal(reversed.budget.expansion.withdrawnBs,0);
    assert.equal(reversed.withdrawals.find(o=>o.id===accepted.data.operationId).reversed,true);
    const warranty={...manual('guarantees','10'),walletId:'bank',walletCurrency:'BOB',walletAmount:'10'};
    const spentWarranty=await admin(path,warranty);
    assert.equal(spentWarranty.status,200);
    assert.equal((await admin('/api/state')).data.wallets.find(w=>w.id==='bank').balance,'790.000000');
    assert.equal((await admin(path)).data.budget.guarantees.withdrawnBs,10);
    assert.equal((await admin(op,{key:'reverse-fictitious-guarantee',command:{type:'reversal',targetId:spentWarranty.data.operationId,rate:'13',note:'Corregir garantía ficticia'}})).status,200);
    const bankExpense={...manual('marketing','10'),walletId:'bank',walletCurrency:'BOB',walletAmount:'10'};
    assert.equal((await admin(path,{...bankExpense,walletAmount:'9'})).status,400);
    assert.equal((await admin(path,bankExpense)).status,200);
    assert.equal((await admin('/api/state')).data.wallets.find(w=>w.id==='bank').balance,'790.000000');
    assert.equal((await admin(path,{id:bankExpense.id,category:bankExpense.category,amountBs:bankExpense.amountBs,date:bankExpense.date,purpose:bankExpense.purpose})).status,400);
    const manualExpense=manual('marketing','20');
    await seedLegacy(store,manualExpense);
    assert.equal((await admin(path,{...manualExpense,walletId:'bank',walletCurrency:'BOB',walletAmount:'20'})).status,409);
    assert.equal((await admin(path)).data.budget.marketing.withdrawnBs,30);
    assert.equal((await store.read()).wallets.find(w=>w.id==='bank').balance,'790.000000');
    const legacySalary=manual('salary','40');
    await seedLegacy(store,legacySalary);
    const cashSalary={...manual('salary','50'),walletId:'binance',walletCurrency:'USDT',walletAmount:'4'};
    const payroll=await admin(path,cashSalary);
    assert.equal(payroll.status,200,JSON.stringify(payroll.data));
    assert.equal((await admin('/api/state')).data.wallets.find(w=>w.id==='binance').balance,'46.000000');
    assert.equal((await admin(path,{...cashSalary,id:randomUUID(),walletAmount:'999',amountBs:'100'})).status,400,'No permite un gasto superior al saldo de la billetera');
    assert.equal((await admin(op,salary('cash-confirmed-limit',100))).status,400,'El retiro tradicional de caja conserva el límite de sueldo confirmado');
    assert.equal((await admin(path)).data.budget.salary.withdrawnBs,90);
    const report=(await admin('/api/report')).data.finance;
    assert.equal(report.salaryWithdrawnBOB,'50.000000');
    assert.equal(report.salaryAvailableBOB,'93.800000');
    assert.equal((await store.read()).wallets.find(w=>w.id==='binance').balance,'46.000000');
    assert.equal((await store.read()).wallets.find(w=>w.id==='bank').balance,'790.000000');
    assert.equal((await admin(op,{key:'reverse-fictitious-wallet-salary',command:{type:'reversal',targetId:payroll.data.operationId,rate:'13',note:'Corregir retiro ficticio'}})).status,200);
    assert.equal((await admin(path)).data.budget.salary.withdrawnBs,40);
    assert.equal((await admin('/api/report')).data.finance.salaryAvailableBOB,'143.800000');
    assert.equal((await store.read()).wallets.find(w=>w.id==='binance').balance,'50.000000');
  }finally{await app.close();await db?.close();}
});

test('Aportes al plan: usa diferencias del reparto acumulado para ventas, pérdidas, redondeos y otros ajustes',()=>{
 const sale=(id,profit,date,extra={})=>({id,type:'sale',product:id,serviceType:'Perfil',date:'2026-12-'+date+'T12:00:00Z',saleDate:'2026-12-'+date,costBOB:'30',incomeBOB:String(30+profit),profitBOB:String(profit),costEvidence:'confirmed',...extra});
 const operations=[sale('Anterior',40,'01'),sale('Netflix',10,'03'),sale('Ridículo',90,'04'),sale('Otro',0.01,'05',{costEvidence:'approximate'}),
  sale('Pérdida',-12,'06'),{id:'undo',type:'reversal',date:'2026-12-07T12:00:00Z',reverses:'Ridículo',originalType:'sale'},sale('Recuperación',3.09,'08'),
  {id:'fx',type:'transfer',date:'2026-12-09T12:00:00Z',rate:'12',profitUSDT:'-0.003'}];
 const state={financeBaseline:{date:'2026-12-02T00:00:00Z'},loans:[]};
 const result=financeBudgetView({state,operations,withdrawals:[]},{history:true});
 assert.equal(result.history.length,5);
 const found=result.history.find(r=>r.product==='Netflix');
 assert.equal(found.date,'2026-12-03');assert.equal(found.variant,'Perfil');
 assert.equal(found.grossBs,40);assert.equal(found.costBs,30);assert.equal(found.profitBs,10);
 assert.deepEqual(found.contributions,{salary:4,expansion:3,guarantees:2,marketing:1});
 assert.equal(result.history.find(r=>r.product==='Otro').estimated,true);
 assert.equal(result.history.find(r=>r.product==='Pérdida').contributions.salary,-4);
 for(const [k,v] of Object.entries(result.budget)){
  assert.equal(result.history.reduce((sum,row)=>sum+Math.round(row.contributions[k]*100),0),Math.round(v.allocatedBs*100),k);
 }
 assert.equal(financeBudgetView({state,operations,withdrawals:[]}).history,undefined);
});

test('Historial solicitado desde Asesoría: PostgreSQL proyecta venta y variante sin clientes ni credenciales',async()=>{
 const db=new PGlite();await db.waitReady;
 const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 const store=new Store({query,connect:async()=>({query,release(){}})});
 await store.init();const app=await boot(store);
 try{
  await seedBusiness(store);
  await store.operation({type:'sale',providerId:'gudfy',destinationId:'bank',cost:'30',costCurrency:'BOB',received:'40',rate:'13',product:'Netflix',serviceType:'Perfil',
   client:{name:'Dato privado cliente ficticio',phone:'+59170000000'},historical:true,saleDate:today()},'budget-history-sample',actor);
  const admin=await app.login('admin',pass),anon=await app.login();
  assert.equal((await anon(path+'?history=1')).status,401);
  assert.equal((await admin(path)).data.history,undefined);
  const response=await admin(path+'?history=1');
  assert.equal(response.status,200);
  const row=response.data.history.find(r=>r.product==='Netflix');assert.equal(row.variant,'Perfil');
  assert.deepEqual(row.contributions,{salary:4,expansion:3,guarantees:2,marketing:1});
  assert.doesNotMatch(JSON.stringify(response.data),/Dato privado|\+59170000000|sealed|password/);
 }finally{await app.close();await db.close();}
});

for(const storage of ['Memoria','PostgreSQL'])test(storage+': ventas de revendedores informan solo el margen explícito de Central, sin sumar al plan',async()=>{
 const db=storage==='PostgreSQL'?new PGlite():null;
 const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
 if(db)await db.waitReady;
 const store=db?new Store({query,connect:async()=>({query,release(){}})}):new MemoryStore();
 if(db)await store.init();
 await seedBusiness(store);
 const app=await boot(store);
 try{
  const call=await app.login('admin',pass);
  const made=await call('/api/users/save',{username:'referencia',role:'seller',name:'Vendedor de prueba',password:sellerPass});
  assert.equal(made.status,200);
  const seller=await app.login('referencia',sellerPass);
  const before=(await call(path+'?history=1&resellers=1')).data, books=await store.read();
  const base={resellerId:made.data.id,resellerName:'Ejemplo',date:today(),createdAt:new Date().toISOString(),status:'reported',serviceType:'Perfil',createdBy:'admin',retailCents:4000,wholesaleCents:2800,
    clientName:'Dato privado de ejemplo',accountEmail:'cuenta-privada@example.test',sealed:'dato-privado'};
  const completeId=randomUUID();
  await store.createResellerSale({...base,id:completeId,product:'Completa',centralSaleCents:3000,supplierCostCents:2500});
  await store.createResellerSale({...base,id:randomUUID(),product:'Sin precio Central',supplierCostCents:2500,status:'confirmed'});
  await store.createResellerSale({...base,id:randomUUID(),product:'Sin costo Central',centralSaleCents:3000});
  await store.createResellerSale({...base,id:randomUUID(),product:'Solo asignada',status:'assigned',retailCents:null});
  await store.createResellerSale({...base,id:randomUUID(),product:'Estado inconsistente',status:'assigned'});
  const after=(await call(path+'?history=1&resellers=1')).data;
  assert.deepEqual(after.budget,before.budget);
  assert.equal(after.salaryCashAvailableBs,before.salaryCashAvailableBs);
  assert.deepEqual(after.history,before.history);
  assert.equal(after.resellerReferences.length,3);
  assert.deepEqual(after.resellerReferences.find(x=>x.product==='Completa'),{id:completeId,date:today(),product:'Completa',variant:'Perfil',reseller:'Ejemplo',grossBs:30,costBs:25,marginBs:5});
  assert.equal(after.resellerReferences.find(x=>x.product==='Sin precio Central').marginBs,null);
  assert.equal(after.resellerReferences.find(x=>x.product==='Sin costo Central').marginBs,null);
  assert.doesNotMatch(JSON.stringify(after.resellerReferences),/privad|sealed|wholesale|retail/i);
  assert.equal((await seller(path+'?resellers=1')).status,403);
  assert.equal((await call(path+'?history=1')).data.resellerReferences,undefined);
  const onlyReferences=(await call(path+'?resellers=1')).data;
  assert.equal(onlyReferences.history,undefined);
  assert.deepEqual(onlyReferences.resellerReferences,after.resellerReferences);
  assert.equal((await call(path)).data.resellerReferences,undefined);
  assert.deepEqual((await store.read()).wallets,books.wallets);
 }finally{await app.close();if(db)await db.close();}
});

for(const storage of ['Memoria','PostgreSQL'])test(storage+': gasto ya pagado de sueldo con presupuesto positivo y sueldo confirmado cero',async()=>{
  const db=storage==='PostgreSQL'?new PGlite():null;let store=new MemoryStore();
  if(db){
    await db.waitReady;
    const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
    store=new Store({query,connect:async()=>({query,release(){}})});await store.init();
  }
  const app=await boot(store);
  try{
    await store.operation({type:'deposit',walletId:'bank',amount:'473',rate:'13',note:'Fondo ficticio'},'salary-paid-opening',actor);
    await store.operation({type:'finance_baseline',rate:'13'},'salary-paid-baseline',actor);
    await store.operation({type:'sale',providerId:'gudfy',destinationId:'bank',cost:'1',costCurrency:'USDT',received:'525.32',
      rate:'13',product:'Servicio ficticio',client:{name:'Cliente ficticio',phone:''},historical:true,saleDate:today()},'salary-paid-sale',actor);
    await seedLegacy(store,manual('salary','61'));
    const admin=await app.login('admin',pass);
    assert.equal((await admin(path,{...manual('expansion','188','Reinversión ficticia'),walletId:'bank',walletCurrency:'BOB',walletAmount:'188'})).status,200);
    const before=(await admin(path)).data;
    const total=budget=>Math.round(Object.values(budget).reduce((sum,row)=>sum+row.availableBs,0)*100)/100;
    assert.equal(before.budget.salary.availableBs,143.93);
    assert.equal(before.salaryCashAvailableBs,0);
    assert.equal(total(before.budget),263.32);
    assert.equal((await admin(op,salary('salary-confirmed-still-rejects','14'))).status,400);
    const paid={...manual('salary','14','Almuerzo ficticio'),walletId:'bank',walletCurrency:'BOB',walletAmount:'14'};
    const rejected=await admin(path,{...paid,id:randomUUID(),amountBs:'286',walletAmount:'286'});
    assert.equal(rejected.status,400);assert.match(rejected.data.error,/Saldo insuficiente/);
    const preState=await store.read();
    const accepted=await admin(path,paid);
    assert.equal(accepted.status,200,JSON.stringify(accepted.data));
    assert.deepEqual((await admin(path,paid)).data,accepted.data);
    const after=(await admin(path+'?history=1')).data;
    assert.equal(after.budget.salary.availableBs,129.93);
    assert.equal(after.budget.salary.withdrawnBs,75);
    assert.equal(after.salaryCashAvailableBs,0);
    assert.equal(total(after.budget),249.32);
    assert.deepEqual(after.withdrawals.filter(o=>o.id===accepted.data.operationId).map(o=>o.amountBs),[14]);
    const postState=await store.read();
    assert.equal(postState.wallets.find(w=>w.id==='bank').balance,'271.000000');
    assert.equal(postState.operations.length,preState.operations.length+1);
    assert.equal((await admin('/api/report')).data.finance.profitBOB,'512.320000');
    assert.equal((await admin(op,{key:'reverse-paid-lunch',command:{type:'reversal',targetId:accepted.data.operationId,rate:'13',note:'Corrección ficticia'}})).status,200);
    const reversed=(await admin(path)).data;
    assert.equal(reversed.budget.salary.availableBs,143.93);
    assert.equal((await store.read()).wallets.find(w=>w.id==='bank').balance,'285.000000');
  }finally{await app.close();await db?.close();}
});


for(const storage of ['Memoria','PostgreSQL'])test(storage+': gastos ya pagados restan 114 Bs del sueldo sin tocar caja y conservan origen, idempotencia y anulación',async()=>{
 const db=storage==='PostgreSQL'?new PGlite():null;let store=new MemoryStore();
 if(db){
   await db.waitReady;
   const query=async(sql,args)=>!args&&sql.includes('CREATE TABLE')?{rows:await db.exec(sql)}:db.query(sql,args);
   store=new Store({query,connect:async()=>({query,release(){}})});await store.init();
 }
 const app=await boot(store);
 try{
   await seedBusiness(store);
   const admin=await app.login('admin',pass);
   const before=await store.read(),initial=(await admin(path)).data,initialReport=(await admin('/api/report')).data;
   const included=(amount,purpose,source)=>({...manual('salary',amount,purpose),mode:'already_paid',includedConfirmed:true,paymentSource:source});
   const gifts=included('85.40','Regalos personales de prueba','Distribuidor A');
   const spotify=included('28.60','Suscripción personal de prueba','Distribuidor B · 2.20 USDT');
   assert.equal((await admin(path,{...gifts,includedConfirmed:false})).status,400);
   assert.equal((await admin(path,{...gifts,walletId:'bank',walletAmount:'85.40',walletCurrency:'BOB'})).status,400);
   assert.equal((await admin(path,{...gifts,mode:'inventado'})).status,400);
   assert.equal((await admin(path,{...gifts,paymentSource:'x'.repeat(151)})).status,400);
   assert.equal((await admin('/api/users/save',{name:'Otro',username:'otro',password:sellerPass})).status,200);
   const seller=await app.login('otro',sellerPass);
   assert.equal((await seller(path,gifts)).status,403);
   const first=await admin(path,gifts);assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(first.data.source,'included');
   const retry=await admin(path,{...gifts,amountBs:'85,40'});
   assert.deepEqual(retry.data,first.data);
   assert.equal((await admin(path,{...gifts,id:randomUUID()})).status,409);
   assert.equal((await admin(path,{...gifts,id:randomUUID(),paymentSource:'Otro distribuidor'})).status,409);
   const walletVersion={...manual('salary','85.40',gifts.purpose),walletId:'bank',walletAmount:'85.40',walletCurrency:'BOB'};
   assert.equal((await admin(path,walletVersion)).status,409);
   const second=await admin(path,spotify);assert.equal(second.status,200,JSON.stringify(second.data));
   const after=await store.read(),view=(await admin(path+'?history=1')).data,afterReport=(await admin('/api/report')).data;
   assert.deepEqual(after.wallets,before.wallets);assert.deepEqual(after.accounts,before.accounts);
   assert.equal(after.operations.length,before.operations.length+2);
   assert.equal(view.budget.salary.availableBs,Number((initial.budget.salary.availableBs-114).toFixed(2)));
   assert.equal(view.budget.salary.manualWithdrawnBs,114);assert.equal(view.budget.salary.cashWithdrawnBs,0);
   for(const k of ['expansion','guarantees','marketing'])assert.deepEqual(view.budget[k],initial.budget[k]);
   assert.equal(afterReport.finance.profitBOB,initialReport.finance.profitBOB);
   assert.equal(afterReport.finance.salaryWithdrawnBOB,'0.000000');
   assert.equal(afterReport.finance.manualSalaryWithdrawnBOB,'114.000000');
   assert.equal(view.withdrawals.find(r=>r.id===second.data.operationId).paymentSource,spotify.paymentSource);
   assert.equal(view.withdrawals.find(r=>r.id===second.data.operationId).source,'included');
   assert.deepEqual(after.operations.find(o=>o.id===second.data.operationId).entries,[]);
   const backup=await store.backup();assert.doesNotThrow(()=>validateBackup(backup));
   const dirty=structuredClone(backup);dirty.operations.find(o=>o.id===second.data.operationId).budgetWalletAmount='28.600000';
   assert.throws(()=>validateBackup(dirty),/Gasto ya pagado/);
   const restore=await admin(op,{key:'undo-included-sample',command:{type:'reversal',targetId:first.data.operationId,rate:'13',note:'Corregir prueba'}});
   assert.equal(restore.status,200);
   assert.deepEqual((await store.read()).wallets,before.wallets);
   assert.equal((await admin(path)).data.budget.salary.manualWithdrawnBs,28.6);
   assert.equal((await admin(path)).data.withdrawals.find(o=>o.id===first.data.operationId).reversed,true);
   assert.equal((await admin(path,{...gifts,id:randomUUID()})).status,200,'Se puede registrar una corrección después de anular el asiento anterior');
   assert.equal((await admin(path)).data.budget.salary.manualWithdrawnBs,114);
 }finally{await app.close();await db?.close();}
});
