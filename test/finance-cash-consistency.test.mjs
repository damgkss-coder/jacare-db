import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MemoryStore,today} from '../src/store.mjs';
import {financeBudgetView,BUDGET_EXPENSE_KEY_PREFIX} from '../src/finance-budget.mjs';
import {financialReport} from '../src/finance.mjs';
import {validateBackup} from '../src/validation.mjs';

const actor={id:'admin',name:'Admin de prueba',role:'admin'};
const rate='13';
const bank=state=>state.wallets.find(w=>w.id==='bank').balance;
const total=view=>Object.values(view.budget).reduce((n,x)=>n+x.availableBs,0);

test('Capital 200 + ganancia 100 − retiro 30 = 270; sueldo restante 10 y plan restante 70',async()=>{
  const store=new MemoryStore();
  await store.change('test:fixture',null,s=>{s.providers.push({id:'1bolivias',name:'1Bolivias',url:'https://1bolivias.example',archived:false,paymentMode:'sin_configurar',commissionPct:'0'});});
  await store.operation({type:'deposit',walletId:'bank',amount:'200',rate,note:'Capital inicial de prueba'},'capital-inicial',actor);
  await store.operation({type:'finance_baseline',rate},'inicio-asesoria',actor);
  await store.operation({type:'sale',providerId:'1bolivias',directProviderPayment:true,destinationId:'bank',cost:'50',costCurrency:'BOB',received:'150',rate,
     product:'Venta ficticia',client:{name:'Cliente ficticio'}},'venta-ficticia',actor);
  const before=await store.readFinanceBudget({history:true});
  assert.equal(bank(await store.read()),'300.000000');
  const plan=financeBudgetView(before,{history:true});
  assert.equal(plan.budget.salary.availableBs,40);
  assert.equal(total(plan),100);
  const key=BUDGET_EXPENSE_KEY_PREFIX+randomUUID();
  const expense={type:'budget_expense',walletId:'bank',walletCurrency:'BOB',walletAmount:'30.000000',budgetAmountBOB:'30.000000',
     budgetCategory:'salary',budgetDate:today(),note:'Retiro personal de prueba'};
  const saved=await store.operation(expense,key,actor);
  assert.equal((await store.operation(expense,key,actor)).duplicate,true);
  const after=await store.readFinanceBudget();
  const cash=await store.read(),fund=financeBudgetView(after);
  const finance=financialReport(after.state,after.operations);
  assert.equal(bank(cash),'270.000000');
  assert.equal(fund.budget.salary.availableBs,10);
  assert.equal(fund.salaryCashAvailableBs,10);
  assert.equal(total(fund),70);
  assert.equal(finance.profitBOB,'100.000000'); // ganancia de la venta, no el dinero restante
  const backup=await store.backup();
  validateBackup(backup);
  const invalid=structuredClone(backup);
  invalid.operations.find(o=>o.type==='budget_expense').budgetAmountBOB='25.000000';
  assert.throws(()=>validateBackup(invalid),/Gasto de presupuesto inválido/);
  await store.operation({type:'reversal',targetId:saved.id,rate,note:'Anula el retiro de prueba'},'reversa-ficticia',actor);
  const reversed=await store.readFinanceBudget();
  assert.equal(bank(await store.read()),'300.000000');
  assert.equal(total(financeBudgetView(reversed)),100);
  validateBackup(await store.backup());
});
