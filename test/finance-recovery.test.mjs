import test from 'node:test';
import assert from 'node:assert/strict';
import {financialReport} from '../src/finance.mjs';
import {financeBudgetView} from '../src/finance-budget.mjs';
const sale=(id,date)=>({id,type:'sale',date,recordedAt:date,costBOB:'20',incomeBOB:'40',profitBOB:'20',costEvidence:'confirmed',rate:'13',product:'Cuenta'});
test('the old salary is preserved and future margin is split 20/20/30/20/10',()=>{
 const ops=[sale('old','2026-12-26T20:00:00.000Z'),sale('new','2026-12-27T00:30:00.000Z')];
 const state={financeRecoveryFrom:'2026-12-27T00:28:36.000Z',loans:[],inventory:[]};
 const f=financialReport(state,ops,0n,{budgetHistory:true});
 assert.equal(f.projectedSalaryBOB,'12.000000');
 assert.equal(f.projectedRecoveryBOB,'4.000000');
 assert.equal(f.projectedExpansionBOB,'12.000000');
 assert.equal(f.projectedWarrantyBOB,'8.000000');
 assert.equal(f.projectedMarketingBOB,'4.000000');
 assert.equal(f.salaryBOB,'12.000000');assert.equal(f.recoveryBOB,'4.000000');
 assert.deepEqual(f.budgetHistory[0].contributions,{salary:4,expansion:6,guarantees:4,marketing:2,recovery:4});
 assert.deepEqual(f.budgetHistory[1].contributions,{salary:8,expansion:6,guarantees:4,marketing:2,recovery:0});
 const b=financeBudgetView({state,operations:ops,withdrawals:[]},{history:true});
 assert.equal(b.budget.recovery.availableBs,4);
 assert.equal(Object.values(b.budget).reduce((v,x)=>v+x.allocatedBs,0),40);
});
test('policy does not retroactively split previous sales or reduce bank',()=>{
 const state={financeRecoveryFrom:'2026-12-27T00:28:36.000Z',loans:[],wallets:[{balance:500}],inventory:[]};
 const f=financialReport(state,[sale('old','2026-12-26T20:00:00.000Z')]);
 assert.equal(f.projectedSalaryBOB,'8.000000');assert.equal(f.recoveryBOB,'0.000000');assert.equal(state.wallets[0].balance,500);
});
